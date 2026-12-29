"""Local analysis of user-supplied HaluMem snapshots. No provider, downloading or inference."""
from bisect import bisect_left, bisect_right
from collections import Counter, defaultdict
from datetime import datetime
from heapq import heappop, heappush
from itertools import accumulate
from statistics import median
import json

CAPS = (1024, 512, 2048)
RAW_CAP = 262144 - 8192
YEAR = 365 * 86400
METHODS = ('recent', 'referenced')
FORMS = ('none', 'brief', 'dated', 'reference')
MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split()


def wire(pair):
    return json.dumps(pair, ensure_ascii=False, separators=(',',':'))+'\n'


def pairs(z):
    messages=z['dialogue']
    assert messages and len(messages)%2==0
    assert all(m['role']==('user','assistant')[i%2] and isinstance(m['content'],str) for i,m in enumerate(messages))
    return [[(t['role'],t['content']) for t in messages[i:i+2]] for i in range(0,len(messages),2)]


def lengths(sessions,enc):
    # Validate the entire user stream at token-ID level. Keep one raw pair as
    # the indivisible unit in the replay, even if the supplier's turn IDs change.
    groups=[list(map(wire,pairs(z))) for z in sessions]
    encoded=enc.encode_ordinary(''.join(t for g in groups for t in g))
    lens=[]
    ends=[]
    pos=0
    for group in groups:
        for t in group:
            part=enc.encode_ordinary(t)
            assert encoded[pos:pos+len(part)]==part, 'non-additive boundary'
            pos+=len(part)
            lens.append(len(part))
        ends.append(len(lens))
    assert pos==len(encoded)
    return {'pairs':lens,'ends':ends,'total':pos}


def matching(med,long):
    # Map a Medium session to the Long session matching the same timeline slot.
    common=[i for i,z in enumerate(long) if not z.get('is_generated_qa_session')]
    assert len(common)==len(med)
    assert not any(z.get('memory_points') for z in long if z.get('is_generated_qa_session'))
    out=Counter()
    bad=[]
    for i,k in enumerate(common):
        a,b=med[i],long[k]
        assert all(a.get(v)==b.get(v) for v in ['start_time','end_time','memory_points','questions'])
        out['memoryLabels']+=len(a['memory_points'])
        out['sessions']+=1
        x,y=pairs(a),pairs(b)
        if x==y:
            out['noInsertions']+=1
        out['basePairs']+=len(x)
        out['extraWithin']+=len(y)-len(x)
        # Greedy subsequence matching. It is complete for exact sequence existence.
        offset=0
        for u,pair in enumerate(x):
            try:
                j=y.index(pair,offset)
            except ValueError:
                bad.append({'medium':i+1,'long':k+1,'pair':u+1})
                break
            offset=j+1
            out['alignedPairsGreedy']+=1
            out['sameMessageTimes']+=sum(
                a['dialogue'][2*u+n]['timestamp']==b['dialogue'][2*j+n]['timestamp'] for n in [0,1])
        else:
            out['exactSubsequence']+=1
    out['insertedSessions']=len(long)-len(med)
    out['extraStandalone']=sum(len(z['dialogue'])//2 for z in long if z.get('is_generated_qa_session'))
    return common,bad,dict(out)


def relations(sessions,bad):
    # Use exact UTF-8 content equality. Never choose between ambiguous antecedents.
    # Each link is [source session, update session, update index, source index].
    index=defaultdict(list)
    for i,z in enumerate(sessions):
        for j,m in enumerate(z['memory_points']):
            index[m['memory_content']].append((i,j))
    counts=Counter()
    linked=[]
    for i,z in enumerate(sessions):
        for j,m in enumerate(z['memory_points']):
            assert m['is_update'] in ['True','False']
            old=m['original_memories']
            assert isinstance(old,list) and all(isinstance(v,str) for v in old)
            if m['is_update']=='False':
                assert not old
                continue
            counts['updates']+=1
            if not old:
                counts['noPointer']+=1
            counts['pointers']+=len(old)
            counts['duplicatePointer']+=len(old)-len(set(old))
            has=False
            for text in dict.fromkeys(old):
                earlier=[t for t in index.get(text,[]) if t[0]<i]
                if not earlier:
                    cur=[t for t in index.get(text,[]) if t[0]==i]
                    counts['sameSession' if cur else ('laterOnly' if text in index else 'notFound')]+=1
                elif len(earlier)>1:
                    counts['ambiguous']+=1
                else:
                    k,h=earlier[0]
                    if any(q['medium'] in (k+1,i+1) for q in bad):
                        counts['unalignedEndpoint']+=1
                        continue
                    linked.append([k+1,i+1,j+1,h+1])
                    counts['exact']+=1
                    has=True
            counts['updatesLinked']+=int(has)
    assert counts['pointers']==sum(counts[k] for k in ['duplicatePointer','sameSession','laterOnly',
        'notFound','ambiguous','unalignedEndpoint','exact'])
    return dict(counts),linked


def render(m,when,slot,ordinal):
    assert m['is_update'] in ('True','False')
    a=[slot,ordinal,m['memory_content']]
    b=a+[when,m['memory_type'],m['memory_source'],m['is_update']=='True']
    return [wire(r) for r in [a,b,b+[m['original_memories']]]]


def seconds(text):
    month,day,year,hms=text.replace(',','').split()
    dt=datetime(int(year),MONTHS.index(month)+1,int(day),*map(int,hms.split(':')))
    return int((dt-datetime(1970,1,1)).total_seconds())


def sizes(u,z,kind,fmt):
    data=u[kind]
    ends=data['ends']
    raw=[sum(data['pairs'][i:j]) for i,j in zip([0]+ends[:-1],ends)]
    assert sum(raw)==data['total']
    common=list(range(1,len(u['common'])+1)) if kind=='Medium' else u['common']
    notes=[0]*len(raw)
    if fmt!='none':
        for number,session in zip(common,z['sizes'][fmt],strict=True):
            notes[number-1]=sum(session)
    return raw,notes,common


def walk(raw,notes,room):
    # Relative to full-session endings. A prepared job is invisible until it is published.
    assert len(raw)==len(notes) and raw and all(k>0 for k in raw) and all(k>=0 for k in notes)
    prefix=list(accumulate(raw,initial=0))
    book=list(accumulate(notes,initial=0))
    out=[]
    start=0
    active=0
    while True:
        free=room-book[start]
        assert active>=start
        if prefix[active]-prefix[start]>free:
            return out,'carry'
        end=bisect_right(prefix,prefix[start]+free)-1
        assert end>=active
        if end==len(raw):
            return out,None
        if end==start:
            return out,'session'
        limit=(7*free+9)//10
        cross=bisect_left(prefix,prefix[start]+limit)
        # A large incoming session can force synchronous publication.
        cut=min(end,cross)
        assert start<cut<=end
        if cross<=end:
            assert prefix[cut-1]-prefix[start]<limit<=prefix[cut]-prefix[start]
        out.append({'from':start,'through':end,'cut':cut,'oldBook':book[start],
                    'newBook':book[cut],'publishedLate':cross>end,
                    'reusedRaw':prefix[end]-prefix[cut]})
        active=end
        start=cut


def stream(raw,notes,room):
    # Independent chronological simulation. Never estimate the next cut using future labels.
    out=[]
    cut=end=loaded=0
    available=room
    job=None
    for i,size in enumerate(raw):
        while loaded+size>available:
            if end==cut:
                return out,'session'
            b=job if job is not None else end
            later=sum(raw[b:end])
            new=sum(notes[:b])
            out.append({'from':cut,'through':end,'cut':b,'oldBook':room-available,
                        'newBook':new,'publishedLate':job is None,'reusedRaw':later})
            cut=b
            loaded=later
            available=room-new
            if loaded>available:
                return out,'carry'
            job=None
            for m in range(cut+1,end+1):
                if 10*sum(raw[cut:m])>=7*available:
                    job=m
                    break
        loaded+=size
        end=i+1
        assert loaded<=available and sum(raw[cut:end])==loaded
        if job is None and 10*loaded>=7*available:
            job=end
    return out,None


def timeline(lengths,limit,ratio=7):
    # Number of pairs already admitted. Published at the first overflow,
    # not when a preparatory job becomes possible.
    assert lengths and min(lengths)>0 and max(lengths)<=limit
    x=list(accumulate(lengths,initial=0))
    trigger=(ratio*limit+9)//10
    start=0
    cuts=[]
    while x[-1]-x[start]>limit:
        final=bisect_right(x,x[start]+limit)-1
        seek=bisect_left(x,x[start]+trigger)
        early=seek>final
        # No crossing inside the current window: charge a synchronous cut at the last possible pair.
        prepared=min(seek,final)
        assert start<prepared<=final<len(lengths)
        assert x[final]-x[start]<=limit<x[final+1]-x[start]
        if not early:
            assert x[prepared-1]-x[start]<trigger<=x[prepared]-x[start]
            assert x[final]-x[prepared]<=limit-trigger
        cuts.append({'start':start,'prepared':prepared,'through':final,
                     'read':x[prepared]-x[start],'carry':x[final]-x[prepared],
                     'overflowBeforePreparation':early})
        start=prepared
    assert x[-1]-x[start]<=limit
    return cuts


def pair_schedules(u,clock):
    raw=u['Long']
    ends=raw['ends']
    sessions=[raw['pairs'][i:j] for i,j in zip([0]+ends[:-1],ends,strict=True)]
    original=list(range(len(sessions)))
    ordered=sorted(original,key=lambda i:(clock['Long']['ranges'][i][0],i))
    for name,rank in [('original',original),('sorted',ordered)]:
        position={i+1:j+1 for j,i in enumerate(rank)}
        m=[position[i] for i in u['common']]
        sizes=[n for i in rank for n in sessions[i]]
        cuts=timeline(sizes,262144)
        e=list(accumulate(len(sessions[i]) for i in rank))
        yield name,m,cuts,e


class Notes:
    def __init__(self, capacity, protect=False):
        self.capacity = capacity
        self.protect = protect
        self.rows = {}
        self.touches = {}
        self.cut = 0
        self.peak_touches = 0

    def remember_uses(self, keys, when):
        if not self.protect:
            return
        for key in keys:
            if key[0] > self.cut or key in self.rows:
                self.touches[key] = when
        self.peak_touches = max(self.peak_touches, len(self.touches))

    def retire(self, cut, incoming):
        assert self.cut <= cut and all(key[0] <= cut for key in incoming)
        self.cut = cut
        candidates = self.rows | incoming
        selected = {}
        remaining = self.capacity
        if self.protect:
            marked = candidates.keys() & self.touches.keys()
            ranked = sorted(marked, key=lambda key: (self.touches[key], key), reverse=True)
            protected_room = self.capacity // 2
            remainder = self.add(selected, candidates, ranked, protected_room)
            remaining -= protected_room - remainder
        self.add(selected, candidates, sorted(candidates, reverse=True), remaining)
        self.rows = selected
        self.touches = {key: when for key, when in self.touches.items()
                        if key[0] > cut or key in selected}
        assert sum(selected.values()) <= self.capacity

    @staticmethod
    def add(selected, candidates, ranked, room):
        for key in ranked:
            size = candidates[key]
            if key not in selected and size <= room:
                selected[key] = size
                room -= size
        return room


def replay(user, units, clock, cases, capacity):
    raw, _, _ = sizes(user, units, 'Long', 'none')
    spans = clock['Long']['ranges']
    assert len(raw) == len(spans)
    ranked = sorted(range(len(raw)), key=lambda index: (spans[index][0], index))
    sorted_sizes = [raw[index] for index in ranked]
    cuts, failure = stream(sorted_sizes, [0] * len(raw), RAW_CAP)
    assert (cuts, failure) == walk(sorted_sizes, [0] * len(raw), RAW_CAP)
    assert failure is None
    all_positions = {index + 1: position for position, index in enumerate(ranked, 1)}
    positions = {medium: all_positions[long] for medium, long in enumerate(user['common'], 1)}
    inverse = {position: medium for medium, position in positions.items()}
    brief = units['sizes']['brief']
    requests = defaultdict(lambda: defaultdict(list))
    for old, new, update, item in user['links']:
        source, target = positions[old], positions[new]
        assert source < target and spans[ranked[source-1]][1] <= spans[ranked[target-1]][0]
        requests[target][update].append((source, item))

    cache = {'recent': Notes(capacity), 'referenced': Notes(capacity, protect=True)}
    finished = set()
    past_uses = set()
    pending = []
    rows = []
    through_cut = 0
    next_cut = 0

    def flush(when):
        while pending and pending[0][0] <= when:
            ended, position = heappop(pending)
            finished.add(position)
            uses = {key for request in requests[position].values() for key in request}
            assert all(key[0] in finished and key[0] != position for key in uses)
            if position <= through_cut:
                for notes in cache.values():
                    notes.retire(through_cut, collect([position]))
            cache['referenced'].remember_uses(uses, ended)
            past_uses.update(uses)

    def collect(positions_to_add):
        return {(position, item): size for position in positions_to_add if position in inverse
                for item, size in enumerate(brief[inverse[position]-1], 1)}

    for position, index in enumerate(ranked, 1):
        start, end = spans[index]
        flush(start)
        while next_cut < len(cuts) and cuts[next_cut]['through'] < position:
            new_cut = cuts[next_cut]['cut']
            assert through_cut < new_cut < position
            incoming = collect(p for p in range(through_cut + 1, new_cut + 1) if p in finished)
            for notes in cache.values():
                notes.retire(new_cut, incoming)
            through_cut = new_cut
            next_cut += 1

        if position not in inverse:
            continue
        medium = inverse[position]
        for update, required in sorted(requests[position].items()):
            group = cases.get((medium, update))
            if not group:
                continue
            assert len(required) == len(set(required)) and all(key[0] in finished for key in required)
            visible = {key for key in required if key[0] > through_cut}
            assert visible == (set(required) if group == 'present' else set())
            lag = max(start - spans[ranked[source-1]][1] for source, _ in required)

            def original(key):
                return [inverse[key[0]], key[1]]

            rows.append({'key': [user['id'], medium, update], 'group': group,
                         'oldestSeconds': lag, 'required': [original(key) for key in sorted(required)],
                         'usedBefore': [original(key) for key in sorted(set(required) & past_uses)],
                         'methods': {name: {'tokens': sum(notes.rows.values()),
                                            'missing': [original(key) for key in sorted(required)
                                                        if key not in visible and key not in notes.rows]}
                                     for name, notes in cache.items()}})

        # Nothing about the new segment influences its scored starting snapshot.
        assert end > start
        heappush(pending, (end, position))

    flush(max(end for _, end in spans))
    assert next_cut == len(cuts) and len(rows) == len(cases)
    return rows, cache['referenced'].peak_touches


def outcome(row):
    got = [name for name in METHODS if not row['methods'][name]['missing']]
    return {0: 'neither', 2: 'both'}.get(len(got)) or got[0] + 'Only'


def summarize(rows):
    counts = Counter(map(outcome, rows))
    return {key: counts[key] for key in ('both', 'recentOnly', 'referencedOnly', 'neither')}


def details(rows, touch_counts):
    gone = [row for row in rows if row['group'] == 'gone']
    present = [row for row in rows if row['group'] == 'present']
    assert len(gone) == 241 and len(present) == 221
    return {'gone': summarize(gone), 'present': summarize(present),
            'priorUse': summarize([row for row in gone if row['usedBefore']]),
            'firstObservedUse': summarize([row for row in gone if not row['usedBefore']]),
            'throughOneYear': summarize([row for row in gone if row['oldestSeconds'] <= YEAR]),
            'overOneYear': summarize([row for row in gone if row['oldestSeconds'] > YEAR]),
            'perProfile': {str(uid): summarize([row for row in gone if row['key'][0] == uid])
                           for uid in touch_counts},
            'inputTokensMedian': {name: median(row['methods'][name]['tokens'] for row in gone)
                                  for name in METHODS},
            'peakTouchRecordsByProfile': {str(uid): n for uid, n in touch_counts.items()}}


def check_retirement():
    plain, protected = Notes(8), Notes(8, protect=True)
    original = {(1, 1): 4, (2, 1): 4}
    for notes in (plain, protected):
        notes.retire(2, original)
        notes.remember_uses([(1, 1)], 10)
        notes.retire(4, {(3, 1): 4, (4, 1): 4})
    assert set(plain.rows) == {(3, 1), (4, 1)}
    assert set(protected.rows) == {(1, 1), (4, 1)}
    protected.remember_uses([(3, 1), (4, 1)], 20)
    assert (3, 1) not in protected.touches
    protected.retire(5, {(5, 1): 4})
    assert set(protected.rows) == {(4, 1), (5, 1)}
