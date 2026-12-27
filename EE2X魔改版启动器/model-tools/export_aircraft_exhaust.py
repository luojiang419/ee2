import os
"""只读提取原游戏发动机尾迹纹理、粒子参数及已验证喷口挂点。"""
import hashlib
import json
import numpy as np
from armory_model import GameResources, ROOT, N, read_nif, text


def export():
    resources=GameResources();source='fx_J10A_exhaust.nifcache';raw=resources.read(source);data=read_nif(raw,N)
    particle=next(o for o in data.get_global_iterator() if isinstance(o,N.NiParticles))
    controller=particle.controller
    texture=next(text(o.file_name) for o in data.get_global_iterator() if isinstance(o,N.NiSourceTexture) and o.file_name)
    color_data=next(o for o in data.get_global_iterator() if isinstance(o,N.NiColorData))
    colors=[{'time':float(k.time),'rgba':[float(k.value.r),float(k.value.g),float(k.value.b),float(k.value.a)]} for k in color_data.data.keys]
    out=ROOT/'public/armory/aircraft-effects';out.mkdir(parents=True,exist_ok=True)
    image=resources.image(texture,N);image.save(out/'engine-trail.png')
    particle_matrix=np.array(particle.get_transform(data.roots[0]).as_list(),dtype=float)
    manifest=json.loads((ROOT/'public/game-assets/manifest.json').read_text(encoding='utf-8'))['models'];models={}
    for meta in manifest:
        if meta['kind']!='aircraft':continue
        model=meta['source'].replace('\\','/').split('/')[-1];model_raw=resources.read(model)
        if hashlib.sha256(model_raw).hexdigest().lower()!=meta['sourceSha256'].lower():raise ValueError('喷口坐标对应的源模型不一致：'+model)
        scene=read_nif(model_raw,N);vertices=[]
        for root in scene.roots:
            for shape in root.tree():
                if not isinstance(shape,N.NiTriBasedGeom) or not shape.data or shape.flags&1 or not len(shape.data.vertices):continue
                points=np.array([v.as_tuple() for v in shape.data.vertices]);matrix=np.array(shape.get_transform(root).as_list());points=(np.column_stack([points,np.ones(len(points))])@matrix)[:,:3];vertices.append(points[:,[0,2,1]]*[1,1,-1])
        all_v=np.concatenate(vertices);low,high=all_v.min(0),all_v.max(0);center=(low+high)/2;center[1]=low[1]
        glb=(ROOT/'public/game-assets'/meta['file']).read_bytes();doc=json.loads(glb[20:20+int.from_bytes(glb[12:16],'little')])
        accessors=[doc['accessors'][p['attributes']['POSITION']] for m in doc['meshes'] for p in m['primitives']]
        target=max(np.max([a['max'] for a in accessors],axis=0)-np.min([a['min'] for a in accessors],axis=0));factor=float(target/max(high-low));mounts=[]
        for node in scene.get_global_iterator():
            if not isinstance(node,N.NiAVObject) or text(node.name).lower() not in ['tag_trail_12','tag_trail_13']:continue
            matrix=np.array(node.get_transform(scene.roots[0]).as_list());position=(matrix[3,:3][[0,2,1]]*[1,1,-1]-center)*factor
            axis=particle_matrix[2,:3]@matrix[:3,:3];axis=axis[[0,2,1]]*[1,1,-1];axis/=np.linalg.norm(axis)
            if any(np.linalg.norm(position-np.array(m['position']))<.02 for m in mounts):continue
            mounts.append({'tag':text(node.name),'position':position.tolist(),'axis':axis.tolist()})
        if mounts:models[meta['id']]={'mounts':mounts,'effectScale':factor*.5,'source':meta['source'],'sourceSha256':meta['sourceSha256']}
    result={'source':resources.origin(source),'sourceSha256':hashlib.sha256(raw).hexdigest(),'texture':'/armory/aircraft-effects/engine-trail.png','textureSource':resources.origin(texture),'textureSha256':hashlib.sha256(resources.read(texture)).hexdigest(),
            'parameters':{k:float(getattr(controller,k)) for k in ['speed','speed_random','size','lifetime','lifetime_random','emit_start_time','emit_stop_time']},'colors':colors,'models':models,
            'note':'原游戏fx_J10A_exhaust粒子尾迹的显示适配；不是独立加力KF，不包含不存在的原生翻滚动作。'}
    (out/'catalog.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps({'models':{k:len(v['mounts']) for k,v in models.items()},'textureSize':image.size,'source':result['source']},ensure_ascii=False))


if __name__=='__main__':export()
