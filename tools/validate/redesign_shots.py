"""Screenshots of the viewer's UI for the redesign (before / after), with headless Chrome (tools/shoot.py).

    py tools/validate/redesign_shots.py OUT_DIR [--base http://127.0.0.1:8765/]

The project must be served at --base (py -m http.server 8765). One demo at one moment (inf.eS vs deox
on mp_strike, 10:05, round 8, the camera following inf.eS TiPSY) in every state: 2D, 3D, the match
details, the 3D export dialog, the option popovers (when the UI has them), at 1920x1080, 1440x900,
1366x768 and at a browser zoom of 125 % (1920x1080 / 1.25 at device pixel ratio 1.25). The shots are
PNG; docs/screenshots/redesign keeps them as WebP (Pillow: quality 90), to keep the site small."""
import argparse, json, os, subprocess, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
DEMO = "demos/20260903_inf_vs_deox_strike.dm_1"
W2 = "window.cod4 && document.querySelector('#viewport canvas')"
W3 = "window.cod4 && cod4.replay.views['3d'] && cod4.replay.views['3d'].world"


def setup(view, extra=""):
    """seek to 10:05; in 3D follow inf.eS TiPSY with the player models; then extra; wait for the frame"""
    js = "(async()=>{const R=cod4.replay;R.setFocus(8);"
    if view == "3d":
        js += "const v=R.views['3d'];v.setPlayersMode('models');v.setMode('follow');"
    js += "R.seek(605000);R.frame(R.pb.t);await new Promise(r=>setTimeout(r,5000));R.frame(R.pb.t);"
    if view == "3d":
        js += "v.renderFrame(0,0,true);"
    js += extra + "await new Promise(r=>setTimeout(r,600));return 1})()"
    return js


# a rail button by its title (the new UI); absent in the old one -> nothing happens
def rail(title):
    return "{const b=[...document.querySelectorAll('#rail button')].find(b=>b.title===%s);if(b)b.click();}" % json.dumps(title)


def jobs(base, out):
    url = base + "index.html?demo=" + DEMO + "&view=%s"
    j = []
    for size, tag in [("1920x1080", ""), ("1440x900", "-1440x900"), ("1366x768", "-1366x768")]:
        j.append({"url": url % "2d", "out": os.path.join(out, "2d%s.png" % tag), "size": size, "wait": W2, "eval": setup("2d")})
        j.append({"url": url % "3d", "out": os.path.join(out, "3d%s.png" % tag), "size": size, "wait": W3, "eval": setup("3d")})
    j.append({"url": url % "3d", "out": os.path.join(out, "3d-zoom125.png"), "size": "1536x864", "dpr": 1.25, "wait": W3, "eval": setup("3d")})
    j.append({"url": url % "2d", "out": os.path.join(out, "2d-zoom125.png"), "size": "1536x864", "dpr": 1.25, "wait": W2, "eval": setup("2d")})
    j.append({"url": url % "2d", "out": os.path.join(out, "details.png"), "wait": W2, "eval": setup("2d", "document.getElementById('details-btn').click();")})
    j.append({"url": url % "3d", "out": os.path.join(out, "export-3d.png"), "wait": W3, "eval": setup("3d", "cod4.replay.exportBtn.click();")})
    j.append({"url": url % "2d", "out": os.path.join(out, "export-2d.png"), "wait": W2, "eval": setup("2d", "cod4.replay.exportBtn.click();")})
    for title, view, name in [("Layers", "2d", "pop-layers"), ("Heatmap", "2d", "pop-heatmap"), ("Camera", "3d", "pop-camera"),
                              ("Display", "3d", "pop-display"), ("Graphics", "3d", "pop-graphics"), ("Match info", "3d", "pop-info")]:
        j.append({"url": url % view, "out": os.path.join(out, name + ".png"), "wait": W3 if view == "3d" else W2,
                  "eval": setup(view, rail(title) + "if(!document.querySelector('#rail'))throw new Error('no rail');"), "only_new": True})
    return j


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("out")
    ap.add_argument("--base", default="http://127.0.0.1:8765/")
    ap.add_argument("--old", action="store_true", help="the old UI: no rail popovers")
    a = ap.parse_args()
    js = [x for x in jobs(a.base, os.path.abspath(a.out)) if not (a.old and x.pop("only_new", False))]
    for x in js:
        x.pop("only_new", None)
        x.setdefault("delay", 1.0)
    fd, path = tempfile.mkstemp(suffix=".json")
    with os.fdopen(fd, "w") as f:
        json.dump(js, f)
    try:
        subprocess.run([sys.executable, os.path.join(os.path.dirname(HERE), "shoot.py"), "--batch", path], check=True)
    finally:
        os.remove(path)


if __name__ == "__main__":
    main()
