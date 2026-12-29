/* Pass sim.visibleEvents() only. The renderer sees the approved observation
 * stream. It has no reference to the vehicle, a model, or the full audit log. */
(function (root) {
  'use strict';

  function interactionHistory(events) {
    const history = [];
    const ids = new Set(), steps = new Set();
    if (!Array.isArray(events)) return history;

    for (const event of events) {
      if (event?.kind !== 'obs' || !event.id || ids.has(event.id)) continue;
      const at = Number.isFinite(event.seen) ? event.seen : event.at;
      if (!Number.isFinite(at)) continue;
      const d = event.data || {};
      const row = {id: event.id, at};
      switch (event.name) {
        case 'speech.input.final':
          row.kind = 'person';
          row.text = d.text;
          row.seat = Number.isInteger(d.seat) && d.seat >= 0 && d.seat < 4 ? d.seat : null;
          break;

        case 'speech.output.progress': {
          // Each report contains the whole prefix. Only the latest segment
          // completed at this moment. Never reconstruct earlier missing reports.
          const n = d.completed;
          if (d.muted || d.segment_muted || !Number.isInteger(n) || n < 1 || !Array.isArray(d.completed_segments)) continue;
          row.kind = 'cabin';
          row.text = d.completed_segments[n - 1];
          const generation = event.ref ?? d.generation;
          if (generation != null) {
            const key = JSON.stringify([event.boot, generation, n]);
            if (steps.has(key)) continue;
            steps.add(key);
          }
          break;
        }

        case 'speech.output.interrupted':
          row.kind = 'interrupt';
          row.text = d.reason || '播报中断';
          break;

        case 'phone.calls.call_changed':
          row.kind = 'call';
          row.text = event.message;
          break;

        case 'ui.surface.presented':
          if (!Array.isArray(d.visible_ids)) continue;
          row.kind = 'screen';
          row.text = d.visible_ids.length ? '屏幕显示 ' + d.visible_ids.length + ' 个选项' : '屏幕已收起选项';
          break;

        default:
          continue;
      }
      if (typeof row.text !== 'string' || !row.text.trim()) continue;
      ids.add(row.id);
      history.push(row);
    }
    return history;
  }

  root.interactionHistory = interactionHistory;
  if (typeof module !== 'undefined' && module.exports) module.exports = interactionHistory;
})(globalThis);
