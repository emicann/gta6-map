"""Group encounters that are the same thing seen in several places (normalised English name)."""
import json,re,collections
STOP={'a','an','the','of','in','on','at','to','and','with','by','for','his','her','from'}
def norm(n):
    n=n.lower(); n=re.sub(r'\(.*?\)','',n); n=re.sub(r'#\s*\d+|\b\d+(st|nd|rd|th)?\b','',n)
    n=re.sub(r"[^a-z' ]",' ',n); w=[x for x in n.split() if x not in STOP]
    return ' '.join(w)
def groups(L):
    g=collections.defaultdict(list)
    for i in L: g[(i['kind'],norm(i['name']))].append(i['id'])
    return {k:v for k,v in g.items() if len(v)>1 and k[1]}
