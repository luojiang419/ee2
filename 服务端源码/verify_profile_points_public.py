"""核验部署文件、生产账本投影、公开双入口以及保护哈希。"""
import json
import urllib.request
from deploy_mirror_admin import connect,run
from audit_profile_points import ROOT,OUT,DB
from deploy_profile_points import FILES

def main():
    receipt=json.loads((OUT/'deployment-result.json').read_text(encoding='utf-8'))
    client=connect(ROOT/'DOC/服务器.md')
    result={}
    try:
        for name,remote in FILES.items():
            assert run(client,'sha256sum '+remote).split()[0]==receipt['hashes'][name],name
        stage=receipt['stage']
        with client.open_sftp() as sftp:sftp.put(str(ROOT/'服务端源码/verify_profile_points.cjs'),stage+'/user-admin/verify_profile_points.cjs')
        projection=json.loads(run(client,f'cd {stage}/user-admin && NODE_PATH=/opt/ee2x/ee2x_user-admin/node_modules node verify_profile_points.cjs {DB} {stage}/after-data',timeout=180))
        assert projection['protection']==receipt['rehearsal']['protection'],'部署期间保护数据发生变化，需核对真实新局'
        result['projection']=projection
        result['public']=[]
        for port in (3001,4002):
            for uid in (478,174,68,176,2,5):
                url=f'http://115.231.35.105:{port}/api/players/{uid}/profile'
                with urllib.request.urlopen(url,timeout=30) as response:profile=json.load(response)
                latest=profile['matches'][0]
                expected={478:80,174:-50,68:-30,176:-30,2:-50,5:-30}[uid]
                assert latest['mode']=='free_for_all' and latest['points']['delta']==expected,(port,uid,latest['points'])
                assert latest['points']['source']=='ffa_transactions'
                assert all('points' in m for m in profile['matches'])
                if uid==478:
                    ranked=next(m for m in profile['matches'] if m['mode']=='ranked_pvp')
                    assert ranked['points']['delta']==30 and ranked['points']['before']==1860 and ranked['points']['after']==1890
                result['public'].append({'port':port,'userId':uid,'matches':len(profile['matches']),'latestPoints':latest['points']})
        result['health']=run(client,'systemctl show ee2x-user-admin.service -p ActiveState -p NRestarts').strip()
        result['protectionUnchanged']=True
        (OUT/'public-profile-verification.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
        print(json.dumps({'health':result['health'],'profiles':projection['profiles'],'matches':projection['matches'],'statuses':projection['statuses'],'sources':projection['sources'],'missingMatches':projection['missingMatches'],'protectionUnchanged':True,'publicChecks':len(result['public'])},ensure_ascii=False,indent=2))
    finally:client.close()

if __name__=='__main__':main()
