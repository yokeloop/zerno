# Calibration renders for the preview (site/calib.html): every control of the site at a
# few values, one frame at a time, in a copy of the catalog (never the real one).
#   python3 site/scripts/calib-renders.py <sandbox dir> <photo id> <out dir> > ops.json
#   omaraw --headless --catalog <sandbox>/catalog.db apply ops.json
import json, sys, subprocess
S = sys.argv[1]; pid = int(sys.argv[2]); out = sys.argv[3]
ins = json.loads(subprocess.run(["omaraw","--headless","--catalog",f"{S}/catalog.db","inspect","--photo",str(pid),"--full"],capture_output=True,text=True).stdout)
P = {(p["op"],p["field"]): p for p in ins["develop"]["params"]}
def val(op,f): return P[(op,f)]["value"]
def on(op,f): return P[(op,f)].get("enabled", False)
ops = []
def sp(op,f,v): ops.append({"op":"engine.setParam","args":[op,f,v]})
def ex(name): ops.append({"op":"engine.exportJpeg","args":[f"{out}/{pid}-{name}.jpg",800,92]})
def restore(op, fields):
    if all(on(op,f) for f in fields):
        for f in fields: sp(op,f,val(op,f))
    else:
        for f in fields: sp(op,f,val(op,f))
        ops.append({"op":"engine.setModuleEnabled","args":[op,False]})
start = {k: val(*k) for k in [("channelmixerrgb","temperature"),("channelmixerrgb","tint"),("exposure","exposure"),("sigmoid","middle_grey_contrast"),("colorbalancergb","chroma_global")]}
# geometry off for the whole run
sp("ashift","rotation",0); ops.append({"op":"engine.setCrop","args":[0,0,1,1,-1,-1]})
ex("base")
K = start[("channelmixerrgb","temperature")]
for f in [0.7,0.85,1.2,1.45]:
    sp("channelmixerrgb","temperature",round(K*f)); ex(f"temp{f}")
sp("channelmixerrgb","temperature",K)
for t in [-60,-30,30,60]:
    sp("channelmixerrgb","tint",start[("channelmixerrgb","tint")]+t); ex(f"tint{t}")
sp("channelmixerrgb","tint",start[("channelmixerrgb","tint")])
E = start[("exposure","exposure")]
for e in [-1,1]:
    sp("exposure","exposure",E+e); ex(f"exp{e}")
sp("exposure","exposure",E)
C = start[("sigmoid","middle_grey_contrast")]
for c in [-100,-50,50,100]:
    sp("sigmoid","middle_grey_contrast",round(C*2**(c/100),4)); ex(f"con{c}")
sp("sigmoid","middle_grey_contrast",C)
Z = ["noise","ultra_deep_blacks","deep_blacks","blacks","shadows","midtones","highlights","whites","speculars"]
for z in ["speculars","whites","highlights","midtones","shadows","blacks","deep_blacks"]:
    for g in [-1,1]:
        sp("toneequal",z,g); ex(f"tz-{z}{g}")
    sp("toneequal",z,0)
restore("toneequal", Z)
CH = start[("colorbalancergb","chroma_global")]
for s in [-100,-50,50,100]:
    sp("colorbalancergb","chroma_global",round(max(-1,min(1,CH+s/200)),4)); ex(f"sat{s}")
sp("colorbalancergb","chroma_global",CH)
for s in [-100,-50,50,100]:
    sp("colorbalancergb","vibrance",s/100); ex(f"vib{s}")
sp("colorbalancergb","vibrance",val("colorbalancergb","vibrance"))
for name,op,f,vals,fn in [("cla","bilat","detail",[-100,-50,50,100],lambda v:v/100),("tex","diffuse","texture",[-100,-50,50,100],lambda v:v),("dhz","hazeremoval","strength",[-100,-50,50,100],lambda v:v/100),("vig","vignette","brightness",[-100,-50,50,100],lambda v:v/100),("grn","grain","strength",[50,100],lambda v:v)]:
    for v in vals:
        sp(op,f,fn(v)); ex(f"{name}{v}")
    restore(op,[f])
print(json.dumps({"photo":pid,"ops":ops}))
print(json.dumps({f"{a}.{b}": v for (a, b), v in start.items()}), file=sys.stderr)
