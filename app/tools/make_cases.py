"""Generate 12 synthetic demo cases + 12 generated cartoon SVG pets (no real photos)."""
import json, random
r = random.Random(11)
names = ["Biscuit","Mochi","Pepper","Luna","Ziggy","Olive","Tango","Maple","Pip","Juno","Waffles","Nori"]
fur = ["#c8905a","#e8e0d0","#555","#d9a066","#8a6a4a","#f0c987","#b9b9b9","#a0522d","#f4e3c1","#6b5b4d","#e0b080","#333"]
stories = ["Broken leg after a car accident; needs surgery.","Dental extraction and infection treatment.","Parvo treatment, 4 days in isolation.","Skin infection, needs medicine and checks.","Swallowed a sock; emergency surgery.","Eye ulcer, needs specialist care.","Hit by a motorbike; X-rays and a cast.","Heartworm treatment course.","Kitten with a cold and dehydration drip.","Bladder blockage, catheter and stay.","Ear surgery for a chronic infection.","Spay and vaccines before adoption."]
cases = []
for i, n in enumerate(names):
    t = 1 if i % 3 != 1 else 2
    goal = r.choice([300,450,600,800,1200,1800,2500]); raised = int(goal * r.choice([0,.05,.2,.35,.5,.7,.85]))
    cases.append(dict(id=f"demo-{i+1:02d}", name=n, type=t, age_months=r.choice([2,4,8,14,24,48,96]), health=r.choice([1,1,2,3]),
      vaccinated=r.choice([1,2,3]), sterilized=r.choice([1,2,3]), fee=r.choice([0,0,0,30,80]), photo_amt=r.randint(1,8),
      desc_len=r.randint(60,700), quantity=1, goal=goal, raised=raised, days_left=r.choice([2,3,5,7,10,14,21,30]),
      story=stories[i], photo=f"img/pet{i+1:02d}.svg", shelter=f"Demo Shelter {chr(65+i%4)} (fictional)"))
json.dump({"label":"DEMO CASES: synthetic, invented for this demo. No real animal, shelter or bill.","cases":cases}, open("data/cases.json","w"), indent=1)
for i, c in enumerate(cases):
    f = fur[i]; cat = c["type"] == 2
    ears = (f'<polygon points="50,60 62,18 90,50" fill="{f}"/><polygon points="150,60 138,18 110,50" fill="{f}"/>' if cat else
            f'<ellipse cx="42" cy="70" rx="18" ry="34" fill="{f}" stroke="#0003"/><ellipse cx="158" cy="70" rx="18" ry="34" fill="{f}" stroke="#0003"/>')
    svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" role="img" aria-label="Generated cartoon {'cat' if cat else 'dog'}"><rect width="200" height="200" fill="hsl({i*30},60%,88%)"/>{ears}<circle cx="100" cy="100" r="58" fill="{f}"/><circle cx="80" cy="92" r="7" fill="#222"/><circle cx="120" cy="92" r="7" fill="#222"/><ellipse cx="100" cy="116" rx="9" ry="6" fill="#422"/><path d="M100 122 q-10 14 -20 6 M100 122 q10 14 20 6" stroke="#422" fill="none" stroke-width="3"/></svg>'''
    open(f"img/pet{i+1:02d}.svg","w").write(svg)
