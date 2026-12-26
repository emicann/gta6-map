"""Time of day and chapter hints from an English description (used by build_areas.py)."""
import json,re,sys
def tag(d):
    d=(d or '').replace('p.m.','pm').replace('a.m.','am').replace('P.M.','pm').replace('A.M.','am')
    if re.search(r'morning to night|all day|every day', d, re.I): d = re.sub(r'(?i)morning to night', '', d)
    out=[]
    m=re.search(r"\b(\d{1,2})(?::(\d\d))? ?(am|pm|AM|PM)\b\s*(?:-|–|to|and)\s*(\d{1,2})(?::(\d\d))? ?(am|pm|AM|PM)\b",d) or re.search(r"\b(\d{1,2}):(\d\d)()\s*(?:-|–|to|and)\s*(\d{1,2}):(\d\d)()",d)
    def h(a,mi,ap):
        a=int(a)
        if ap and ap.lower()=='pm' and a<12: a+=12
        if ap and ap.lower()=='am' and a==12: a=0
        return f"{a}:{mi or '00'}"
    if m: out.append(f"🕘 tylko {h(m.group(1),m.group(2),m.group(3))}–{h(m.group(4),m.group(5),m.group(6))}")
    else:
        m=re.search(r"\b(?:around|at|after|before|from)\s+(\d{1,2})(?::(\d\d))? ?(am|pm)\b",d,re.I) or re.search(r"\b(?:around|at|after|before|from)\s+(\d{1,2}):(\d\d)()\b",d,re.I)
        if m: out.append(f"🕘 widziane około {h(*m.groups())}")
    if re.search(r"\b(at night|late at night|only at night|night ?time|night-time|after dark|in the dark of night|during the night|nights?\b(?! with| he| she))",d,re.I) and not out: out.append('🌙 w nocy')
    elif re.search(r"\b(during the day|day ?time|in daylight)\b",d,re.I) and not out: out.append('☀️ w dzień')
    if not out:
        if re.search(r"\bmorning\b",d,re.I) and not re.search(r"morning to night",d,re.I): out.append('🌅 rano')
        elif re.search(r"\bevening\b|\bsunset\b|\bdusk\b",d,re.I): out.append('🌇 wieczorem')
    if re.search(r"\b(rain|raining|storm|thunderstorm)\b",d,re.I): out.append('🌧️ w deszczu')
    c=re.search(r'unlocked:?\s*chapter\s*(\d+)|(?:from|after)\s+chapter\s*(\d+)',d,re.I)
    if c: out.append(f"📖 od rozdziału {c.group(1) or c.group(2)}")
    else:
        c=re.search(r'\b(?:during|in|seen in)\s+(?:the first half of\s+)?chapter\s*(\d+)',d,re.I)
        if c: out.append(f"📖 widziane w rozdziale {c.group(1)}")
    return out
