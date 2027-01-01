"""How an encounter shows itself, from the English description only where it says so.
'S': you hear it first (the game shows a sound icon), 'L': something to spot and look at, '': not stated.
Hand fixes in tools/cues.json override this."""
import re
SOUND = re.compile(r"\b(you('ll| will| can)?\s+(hear|be able to hear)|heard|hearing|noises?|screams?|screaming|shouts?|shouting|yell(s|ing)?|"
                   r"cry(ing)?|cries|gunshots?|gunfire|bark(s|ing)|howl(s|ing)?|roars?|moan(s|ing)?|radio|music|sound of|follow the sound|"
                   r"calls? for help|calling for help|explosion|beeping|singing|arguing loudly)\b", re.I)
LOOK = re.compile(r"\b(see|seen|spot|spotted|notice|look (at|for|closely)|focus|watch(ing)?|strange|weird|odd|staring|stares|glowing|"
                  r"lying|sitting|standing|stands|floating|hiding)\b", re.I)
def cue(desc):
    d = re.sub(r"\bsounds? like\b", '', desc or '', flags=re.I)
    return 'S' if SOUND.search(d) else 'L' if LOOK.search(d) else ''
