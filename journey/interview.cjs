'use strict';
const readline=require('node:readline');
function writeLine(output, text) {
  return new Promise((resolve, reject) => {
    output.write(text + '\n', error => error ? reject(error) : resolve());
  });
}

async function interact(visit, input = process.stdin, output = process.stdout) {
  const rl = readline.createInterface({input, output, crlfDelay: Infinity});
  const done = Promise.withResolvers();
  let phase = 'drive';
  let closed = false;
  let firstFeedback = null;

  function feedback(followup = null) {
    phase = 'done';
    try {
      visit.saveFeedback(firstFeedback, followup);
      done.resolve(visit.summary);
    } catch (error) { done.reject(error); }
    finally { rl.close(); }
  }

  function stop(cancelled) {
    const finishing = visit.finish(cancelled);
    if (phase !== 'drive') return;
    phase = 'stopping';
    finishing.then(result => {
      if (closed || result.status === 'cancelled') return feedback();
      phase = 'feedback';
      rl.setPrompt('刚才哪儿很顺，哪儿费劲？有没有哪一刻和你预期不一样？可以直接回车。\n');
      rl.prompt();
    }).catch(done.reject);
  }

  function interrupt() {
    if (phase === 'drive' || phase === 'stopping') stop(true);
    rl.close();
  }

  rl.on('line', raw => {
    const started = visit.clock();
    const text = raw.trim();
    if (phase === 'feedback' || phase === 'followup') {
      if (text === '/exit') return feedback();
      const answer = text ? raw : '';
      if (phase === 'followup') return feedback(answer);
      firstFeedback = answer;
      phase = 'followup';
      rl.setPrompt('如果刚才有想做的事，最后怎么样了？\n');
      rl.prompt();
      return;
    }
    if (phase === 'stopping' && text === '/exit') return stop(true);
    if (phase !== 'drive' || !text) return;
    if (text === '/quit' || text === '/exit') return stop(text === '/exit');
    try {
      visit.submit(text, started).then(() => {
        if (phase === 'drive' && !closed) rl.prompt(true);
      }).catch(error => { stop(true); done.reject(error); });
    } catch (error) { stop(true); done.reject(error); }
  });
  rl.once('close', () => {
    closed = true;
    if (phase === 'drive') stop(true);
    else if (phase === 'feedback' || phase === 'followup') feedback();
  });
  rl.on('SIGINT', interrupt);
  process.on('SIGINT', interrupt);
  rl.setPrompt('你　');
  rl.prompt();
  try { return await done.promise; }
  finally {
    process.off('SIGINT', interrupt);
    rl.close();
    await visit.finish();
  }
}

module.exports={interact};
