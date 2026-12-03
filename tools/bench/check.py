"""After a change: the benchmark sections, the quality capture and both comparisons against the baseline.

    py tools/bench/check.py <tag> [--bench 3d,2d] [--quality json,2d,3d] [--base baseline]

-> tools/bench/out/<tag>/: bench.json / bench_vs_<base>.md, quality/, quality_vs_<base>.json; prints the summary. Exit code 1 when
the quality check fails (an image outside the noise floor, a JSON / digest / text difference)."""
import argparse, json, os, subprocess, sys
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'out')
# the 3D noise floor: two captures of the same code (out/recheck against out/baseline) differ at random on alpha-tested foliage edges (the
# GPU's own variation from render to render). A change passes when no 3D picture differs in more than 1.5 x the most differing picture of
# the noise and all 3D pictures together in no more than 1.5 x the noise's total (a real change moves many pixels in many pictures)
NOISE_FACTOR = 1.5


def noise():
    """the noise samples: captures of the baseline code against the baseline (recheck, recheck2, ...) -> (the most differing 3D
    picture, the largest 3D total) over all of them"""
    nmax = ntot = 0
    for d in sorted(os.listdir(OUT)):
        f = os.path.join(OUT, d, 'quality_vs_baseline.json')
        if not d.startswith('recheck') or not os.path.exists(f):
            continue
        v = [x for k, x in json.load(open(f))['images'].items() if k.startswith('3d/') and isinstance(x, dict)]
        nmax, ntot = max(nmax, max(x['diffPx'] for x in v)), max(ntot, sum(x['diffPx'] for x in v))
    return nmax, ntot


def run(args):
    print('>', ' '.join(args), flush=True)
    return subprocess.call([sys.executable, '-u'] + args)          # (-u: progress lines as they come)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('tag')
    ap.add_argument('--bench', default='')
    ap.add_argument('--quality', default='json,2d,3d')
    ap.add_argument('--base', default='baseline')
    a = ap.parse_args()
    if a.bench:
        run([os.path.join(HERE, 'bench.py'), 'run', a.tag, '--only', a.bench])
        run([os.path.join(HERE, 'report.py'), a.tag, a.base])
    if a.quality:
        run([os.path.join(HERE, 'quality.py'), 'capture', a.tag, '--only', a.quality])
        sys.path.insert(0, HERE)
        import quality
        rep, bad = quality.compare(a.base, a.tag, os.path.join(OUT, a.tag, 'quality_sheet.jpg'))
        # 3D pictures within the noise floor (the GPU's own variation) pass
        fails = []
        nmax, ntot = noise()
        for k, v in rep['images'].items():
            if not isinstance(v, dict):
                fails.append((k, v))
            elif k.startswith('3d/') and v['diffPx'] <= NOISE_FACTOR * nmax:
                continue
            elif v['diffPx']:
                fails.append((k, v))
        tot3 = sum(v['diffPx'] for k, v in rep['images'].items() if k.startswith('3d/') and isinstance(v, dict))
        if tot3 > NOISE_FACTOR * ntot:
            fails.append(('3D total', '%d px differ, noise total %d' % (tot3, ntot)))
        other = [f for f in bad if not f.endswith('.png')]
        s = rep['summary']
        print(json.dumps(s, indent=1))
        im3 = [v for k, v in rep['images'].items() if k.startswith('3d/') and isinstance(v, dict)]
        if im3:
            print('3D: %d pictures, the most differing %d px (noise %d), total %d px (noise %d), largest channel delta %d' % (
                len(im3), max(v['diffPx'] for v in im3), nmax, sum(v['diffPx'] for v in im3), ntot, max(v['maxDelta'] for v in im3)))
        for k, v in fails[:20]:
            print('  FAIL', k, v)
        for f in other[:20]:
            print('  FAIL', f)
        ok = not fails and not other
        print('QUALITY', 'PASS' if ok else 'FAIL')
        sys.exit(0 if ok else 1)


if __name__ == '__main__':
    main()
