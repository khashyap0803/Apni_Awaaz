"""Extracts per-speaker word recordings from the TORGO dysarthric speech
database (Hugging Face mirror: abnerh/TORGO-database, parquet shards) into
<out>/<speaker>/<word>/<session>_<utterance>_<mic>.wav for scripts/evaluate.mjs.

Only words a speaker recorded at least twice (different sessions/utterances)
are kept, and each recording is written once (head mic preferred), so a test
recording is never a copy of a taught one.

  pip install pyarrow
  python scripts/torgo_extract.py train-00003-of-00004.parquet torgo-wav

TORGO is free for research use; it is not redistributed in this repository.
Rudzicz, Namasivayam & Wolff (2012), Language Resources and Evaluation 46(4).
"""
import pyarrow.parquet as pq, collections, sys, os, re
src, out = sys.argv[1], sys.argv[2]
t = pq.read_table(src, columns=['audio', 'transcription'])
aud = t.column('audio').combine_chunks()
paths = aud.field('path').to_pylist()
tr = [x.strip().lower() for x in t.column('transcription').to_pylist()]
# group distinct recordings (speaker, session, utterance) per word; prefer headMic
best = {}
for i, p in enumerate(paths):
    if len(tr[i].split()) != 1: continue
    spk, sess, mic, utt = p[:-4].split('_')
    key = (spk, tr[i], sess, utt)
    if key not in best or mic == 'headMic': best[key] = (i, mic)
by = collections.defaultdict(list)
for (spk, w, sess, utt), (i, mic) in best.items(): by[(spk, w)].append((sess, utt, mic, i))
n = 0
for (spk, w), recs in by.items():
    if len(recs) < 2: continue
    word = re.sub(r'[^a-z]', '', w)
    d = os.path.join(out, spk, word); os.makedirs(d, exist_ok=True)
    for sess, utt, mic, i in sorted(recs):
        b = aud.field('bytes')[i].as_py()
        with open(os.path.join(d, f's{sess}_{utt}_{mic}.wav'), 'wb') as f: f.write(b); n += 1
print('wrote', n, 'files')
for spk in sorted(set(k[0] for k in by)):
    words = [w for (s, w), r in by.items() if s == spk and len(r) >= 2]
    print(spk, len(words), 'words with >=2 recordings')
