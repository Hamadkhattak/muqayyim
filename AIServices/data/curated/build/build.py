import sys, json, csv, os
sys.path.insert(0,'.')
from roles_src import ROLES, SO, PK
from groups import G, OPTIONAL
T={}
def topics(r):
    if r not in T:
        p=f'topics/topics_{r}.txt'
        T[r]=set(open(p).read().split()) if os.path.exists(p) else set()
    return T[r]
SRC={"R":"roadmap.sh role roadmap (github.com/kamranahmedse/developer-roadmap, commit 2584fbd)",
     "S":"Stack Overflow Developer Survey 2025, professional developers, >=10% usage",
     "P":"Qureos: Most In-Demand Tech Jobs in Pakistan (skills listed per role)",
     "C:AZ400":"Microsoft AZ-400 DevOps Engineer study guide, skills measured",
     "C:PMLE":"Google Cloud Professional ML Engineer exam guide v4.0",
     "C:GUX":"Google UX Design Professional Certificate (Coursera), skills and tools listed",
     "C:GDA":"Google Data Analytics Professional Certificate (Coursera), skills and tools listed",
     "C:APPLE":"Apple Develop in Swift curriculum guide",
     "C:SRE":"Google, Site Reliability Engineering book, table of contents (sre.google)",
     "O":"O*NET technology skills of the related occupation (computed locally from software_skills.csv; not yet applied)"}
out=[]; rows=[]; problems=[]
for r in ROLES:
    sk=[]
    for name,kind,slugs,certs in r['skills']:
        ev=[]; bad=[]
        for s in slugs:
            rm,slug=s.split(':')
            (ev if slug in topics(rm) else bad).append(s)
        if bad: problems.append(f"{r['id']}: missing roadmap slug {bad}")
        e=set()
        if ev: e.add('R')
        if name in SO: e.add('S')
        if name in PK.get(r['id'],[]): e.add('P')
        for c in certs: e.add('C:'+c)
        n=len({x[0] for x in e})
        sk.append(dict(skill=name,kind=kind,evidence=sorted(e),roadmap_topics=ev,
                       importance='essential' if n>=2 else 'optional',_n=n,_r='R' in e))
    # merge alternatives into any-of requirements
    by={x['skill']:x for x in sk}; merged=[]; used=set()
    for x in sk:
        if x['skill'] in used: continue
        grp=next((g for g in G.get(r['id'],[]) if x['skill'] in g),None)
        if grp:
            missing=[s for s in grp if s not in by]
            if missing: problems.append(f"{r['id']}: group member not defined {missing}")
            mem=[by[s] for s in grp if s in by]; used.update(s['skill'] for s in mem)
            e=sorted(set().union(*[set(m['evidence']) for m in mem]))
            n=len({z[0] for z in e})
            merged.append(dict(skill=' / '.join(m['skill'] for m in mem),any_of=[m['skill'] for m in mem],kind='tool' if all(m['kind']=='tool' for m in mem) else 'practice',
                evidence=e,roadmap_topics=sum([m['roadmap_topics'] for m in mem],[]),importance='essential' if n>=2 else 'optional',_n=n,_r='R' in e))
        else:
            x['any_of']=[x['skill']]; merged.append(x); used.add(x['skill'])
    sk=merged
    for x in sk:  # team decisions (groups.OPTIONAL): optional whatever the evidence
        note=OPTIONAL.get(r['id'],{}).get(x['skill'])
        if note: x['importance']='optional'; x['importance_note']=f"team decision: {note}"
    if any(x['_n']==0 for x in sk): problems.append(f"{r['id']}: no evidence for {[x['skill'] for x in sk if x['_n']==0]}")
    sk=[x for x in sk if x['_n']>0]
    # keep at most 15: drop weakest optional entries last in list
    sk.sort(key=lambda x:(-x['_n'],)) if False else None
    while len(sk)>15:
        weakest=min(range(len(sk)),key=lambda i:(sk[i]['_n'],-i))
        problems.append(f"{r['id']}: trimmed {sk[weakest]['skill']}"); sk.pop(weakest)
    if len(sk)<8: problems.append(f"{r['id']}: only {len(sk)} requirements")
    ess=sum(x['importance']=='essential' for x in sk)
    for x in sk: x.pop('_n'); x.pop('_r')
    out.append(dict(id=r['id'],title=r['title'],family=r['family'],description=r['desc'],
                    related_onet_code=r['onet'],evidence_roadmaps=r['roadmaps'],required_skills=sk))
    for x in sk: rows.append([r['title'],x['skill'],x['kind'],x['importance'],' '.join(x['evidence']),'',''])
    print(f"{r['title']:36} {len(sk):2} skills, {ess:2} essential")
doc=dict(dataset="muqayyim-curated-modern-roles",version="1.0.0-draft",created="2026-10-17",
  status="DRAFT - pending team review",
  method="Roles chosen where O*NET IT occupations have no specific equivalent and at least one independent source describes the role. Skill evidence: R=listed in that role's roadmap.sh roadmap; S=used by >=10% of professional developers (SO 2025); P=listed for that role in a Pakistan in-demand jobs guide; C=named in an official certification outline. importance=essential when evidence comes from >=2 different source types, else optional. Alternatives (e.g. React or Angular) form one requirement satisfied by any member (any_of). Skills must be mapped to Muqayyim skill keys before import; from_onet is computed locally from O*NET software_skills.csv.",
  sources=SRC,roles=out)
json.dump(doc,open('out/modern_roles_v1.json','w'),indent=2,ensure_ascii=False)
with open('out/review.csv','w',newline='') as f:
    w=csv.writer(f); w.writerow(['role','skill','kind','importance','evidence','reviewer_decision (keep/drop/change)','reviewer_note']); w.writerows(rows)
print('\n'.join(problems))
