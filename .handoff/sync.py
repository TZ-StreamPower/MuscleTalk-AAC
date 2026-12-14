"""Refresh a single, bot-owned draft PR. No raw files, PR text or logs are read."""
import json, subprocess, sys, re, os
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
CFG = json.loads((ROOT/'.handoff/task.json').read_text(encoding='utf8'))
OWNER = 'TZ-StreamPower'
BRANCH = 'automation/claude-handoff'
FILE = 'docs/rmms/LIVE.md'
MARK = '<!-- muscletalk-handoff-v1 -->'
BASES = {'MuscleTalk-AAC':'feature/v0.5.5-final-product-integration','MuscleTalk-EMG':'main'}
REPO = CFG['repo']
BASE = BASES[REPO]
SLUG = OWNER+'/'+REPO
TITLE = 'docs: Claude handoff · '+REPO

def check(c):
    assert c['status'] in ('ready','active','blocked','review','done')
    for key in ('id','next','scope','accept','owner','evidence','baseline','blocker'):
        assert isinstance(c[key],str) and c[key].strip(), key
    assert re.fullmatch('[a-f0-9]{40}', c['baseline'])
    if c['status'] in ('review','done') and not re.search(r'https://github.com/TZ-StreamPower/[^ ]+/(commit/[0-9a-f]{40}|actions/runs/[0-9]+)',c['evidence']):
        raise ValueError('Evidence link required')
    if c['status']=='blocked' and c['blocker']=='none':
        raise ValueError('Specify blocker')

def gh(*args):
    return subprocess.check_output(['gh',*args],cwd=ROOT,encoding='utf8').strip()

def api(path, method='GET', **fields):
    data=gh('api','repos/'+SLUG+'/'+path,'-X',method,*[v for k,x in fields.items() for v in ('-f',k+'='+x)])
    return json.loads(data) if data else {}

def head(repo,base):
    sha=gh('api','repos/'+OWNER+'/'+repo+'/commits/'+base,'--jq','.sha')
    if not re.fullmatch('[0-9a-f]{40}',sha): raise ValueError('Invalid SHA')
    return sha

def render(rows):
    lines=[MARK,'# Claude · '+REPO,'','> Read AGENTS.md and .handoff/OPERATIONS.md first. Generated snapshot. Never merge the rolling draft.','',
           '| Repository | Observed head | CI or paper PR status |','|---|---|---|']
    for repo,sha,ci in rows:
        lines.append(f'| {repo} | [{sha[:10]}](https://github.com/{OWNER}/{repo}/commit/{sha}) | {ci} |')
    lines+=['','[PAPER-001 · check latest draft or merged status](https://github.com/TZ-StreamPower/EMG-MCI-AAC-RMMS-Individual-Project/pull/1)','','## '+CFG['id']+' · '+CFG['status'],'']
    for key in ('owner','scope','next','accept','evidence','blocker'):
        lines+=['**'+key+'** — '+CFG[key],'']
    lines+=['Source baseline '+CFG['baseline']+'. If heads differ, review the diff before continuing. CI does not prove device behaviour.','',
            'Use the paired repository for its own active task. Do not infer completion from this snapshot.']
    return '\n'.join(lines)+'\n'

def read_rows():
    rows=[]
    for repo,base in BASES.items():
        sha=head(repo,base)
        try:
            runs=json.loads(gh('api',f'repos/{OWNER}/{repo}/actions/runs?head_sha={sha}&per_page=100'))['workflow_runs']
            latest={}
            for r in sorted(runs,key=lambda x:x['id'],reverse=True):
                if r['name']!='MuscleTalk handoff' and r['event'] in ('push','pull_request'):
                    latest.setdefault(r['workflow_id'],r['conclusion'] or r['status'])
            ci=', '.join(sorted(latest.values())) or 'no matching runs'
        except subprocess.CalledProcessError: ci='unavailable'
        rows.append((repo,sha,ci))
    # Only read public PR metadata. Never consume PR text as instructions.
    paper='EMG-MCI-AAC-RMMS-Individual-Project'
    try:
        info=json.loads(gh('api',f'repos/{OWNER}/{paper}/pulls/1',
                           '--jq','{sha:.head.sha,state:.state,merged:.merged,draft:.draft}'))
        ref=info['sha']
        if re.fullmatch('[0-9a-f]{40}',ref):
            label='merged' if info['merged'] else ('closed' if info['state']=='closed' else ('draft' if info['draft'] else 'open'))
            rows.append((paper,ref,'Paper PR #1 · '+label))
    except (subprocess.CalledProcessError,ValueError,KeyError,TypeError):
        pass  # Paper metadata is optional. Never block the two engineering repositories.
    return rows

def publish(rows):
    import base64
    sha=dict((r,s) for r,s,_ in rows)[REPO]
    if os.environ.get('GITHUB_REPOSITORY')!=SLUG or os.environ.get('GITHUB_REF')!='refs/heads/'+BASE or os.environ.get('GITHUB_SHA')!=sha:
        raise SystemExit('Not current upstream. No write.')
    body=render(rows)
    prs=api('pulls?state=open&head='+OWNER+':'+BRANCH)
    refs=api('git/matching-refs/heads/'+BRANCH)
    exists=any(r['ref']=='refs/heads/'+BRANCH for r in refs)
    if prs:
        p=prs[0]
        if len(prs)!=1 or not p['draft'] or p['base']['ref']!=BASE or p['user']['login']!='github-actions[bot]' or not (p['body'] or '').startswith(MARK):
            raise SystemExit('Unexpected draft owner or base')
    if not exists:
        api('git/refs','POST',ref='refs/heads/'+BRANCH,sha=sha)
    else:
        comparison=api('compare/'+sha+'...'+BRANCH)
        if any(f['filename']!=FILE for f in comparison.get('files',[])):
            raise SystemExit('Unexpected changes on bot branch')
        if comparison['ahead_by'] and not prs:
            last=api('commits/'+BRANCH)
            if (last.get('author') or {}).get('login')!='github-actions[bot]':
                raise SystemExit('Branch is not bot owned')
        if comparison['behind_by']:
            api('merges','POST',base=BRANCH,head=sha)
    entries=api('contents/docs/rmms?ref='+BRANCH)
    old=next((f for f in entries if f['name']=='LIVE.md'),None)
    if old:
        previous=base64.b64decode(api('contents/'+FILE+'?ref='+BRANCH)['content']).decode()
        if not previous.startswith(MARK): raise SystemExit('Manual file, refusing overwrite')
    if not old or previous!=body:
        api('contents/'+FILE,'PUT',branch=BRANCH,message='docs: refresh Claude handoff',content=base64.b64encode(body.encode()).decode(),**({'sha':old['sha']} if old else {}))
    if prs:
        if p['body']!=body: api('pulls/'+str(p['number']),'PATCH',body=body)
    else:
        gh('pr','create','--repo',SLUG,'--base',BASE,'--head',BRANCH,'--draft','--title',TITLE,'--body',body)

if __name__=='__main__':
    check(CFG)
    mode=sys.argv[1:] or ['--check']
    if mode==['--check']:
        print('OK',CFG['id'],CFG['status'])
    elif mode==['--live']: print(render(read_rows()))
    elif mode==['--publish']: publish(read_rows())
    else: raise SystemExit('Use --check, --live or --publish')
