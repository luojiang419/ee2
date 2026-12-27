import os
"""保留NIF层级、蒙皮和原KF关键帧的武备库专用只读导出器。"""
from pathlib import Path
import base64
import gzip
import hashlib
import inspect
import io
import json
import math
import sys
import time
import tempfile
import numpy as np
sys.path.insert(0, str(Path(__file__).resolve().parent))
from game_resources import GameResources, ROOT, GAME
from ee2_nif import read_nif
from model_cache_support import source_stamp
from armory_cache import REVISION, lookup, store

sys.path.insert(0, str(Path(__file__).resolve().parent / 'python-deps'))
inspect.getargspec = getattr(inspect, 'getargspec', inspect.getfullargspec)
time.clock = getattr(time, 'clock', time.perf_counter)
from pyffi.formats.nif import NifFormat as N

CACHE = ROOT / 'public/armory/cache'
VERSION = 'native-nif-kf-8-material-fallback'


def text(v):
    return v.decode('utf-8', errors='replace').strip('\x00') if isinstance(v, bytes) else str(v)


def array(values, dtype='<f4'):
    return base64.b64encode(np.asarray(values, dtype=dtype).tobytes()).decode('ascii')


def matrix(m):
    return [float(x) for row in m.as_list() for x in row]


def value(v):
    if hasattr(v, 'w'):
        return [float(v.x), float(v.y), float(v.z), float(v.w)]
    if hasattr(v, 'x'):
        return [float(v.x), float(v.y), float(v.z)]
    return float(v)


def key_group(group, keys=None, mode=None):
    keys = list(group.keys) if keys is None else list(keys)
    if not keys:
        return None
    result={'mode':int(group.interpolation) if mode is None else mode, 'keys':[]}
    for k in keys:
        v=value(k.value)
        if not all(math.isfinite(x) for x in (v if isinstance(v,list) else [v])):continue
        item={'t':float(k.time),'v':v}
        if hasattr(k,'forward'):item['out']=value(k.forward)
        if hasattr(k,'backward'):item['in']=value(k.backward)
        if hasattr(k,'tbc'):item['tbc']=[float(k.tbc.t),float(k.tbc.b),float(k.tbc.c)]
        result['keys'].append(item)
    result['keys'].sort(key=lambda k:k['t'])
    return result if result['keys'] else None


def track_data(data):
    if not data:return {}
    result={}
    if hasattr(data,'translations'):
        group=key_group(data.translations)
        if group:result['position']=group
    if hasattr(data,'scales'):
        group=key_group(data.scales)
        if group:result['scale']=group
    if getattr(data,'num_rotation_keys',0):
        mode=int(data.rotation_type)
        if mode==4:result['euler']=[key_group(g) for g in data.xyz_rotations]
        else:
            group=key_group(None,data.quaternion_keys,mode)
            if group:result['quaternion']=group
    return result


def changing(track):
    for prop,group in track.items():
        groups=group if prop=='euler' else [group]
        for g in groups:
            if not g or len(g['keys'])<2:continue
            values=[k['v'] if isinstance(k['v'],list) else [k['v']] for k in g['keys']]
            if prop=='quaternion':
                normalized=[]
                for v in values:
                    length=math.sqrt(sum(x*x for x in v))
                    if length>1e-12:normalized.append([x/length for x in v])
                if normalized and any(abs(sum(a*b for a,b in zip(normalized[0],v)))<1-1e-8 for v in normalized[1:]):return True
            elif any(max(v[i] for v in values)-min(v[i] for v in values)>1e-4 for i in range(len(values[0]))):return True
    return False


def export(entry_id, variant=''):
    cached = lookup(entry_id, variant)
    if cached:
        print(json.dumps(cached), flush=True)
        return
    catalog=json.loads((ROOT/'public/armory/catalog.json').read_text(encoding='utf-8'))
    entry=next((x for x in catalog['entries'] if x['id']==entry_id),None)
    if not entry:raise ValueError('该单位未收录，请刷新武备库')
    model=variant or entry['model']
    if model not in [x['id'] for x in entry['modelVariants']]:raise ValueError('该单位没有所选模型样式')
    resources = GameResources()
    origins = [resources.origin(model), *[resources.origin(a['file']) for a in entry['actions'] if a['available']]]
    identity = json.dumps({'version': VERSION, 'converter': REVISION, 'entry': entry_id, 'model': model,
                           'actions': entry['actions'], 'sources': catalog.get('sources', []),
                           'schema': catalog.get('schema'), 'assets': source_stamp(GAME, origins)}, sort_keys=True)
    key=hashlib.sha256(identity.encode()).hexdigest()[:20]
    CACHE.mkdir(parents=True,exist_ok=True);dest=CACHE/(key+'.json.gz')
    # 完整导出后才登记请求索引；不存在有效索引的旧/损坏副本重新生成。
    raw=resources.read(model);data=read_nif(raw,N)
    nodes=[];objects=[];node_ids={};mesh_count=0;triangles=0;texture_cache={};warnings=[]
    def visit(node,parent=-1):
        if not isinstance(node,N.NiAVObject) or id(node) in node_ids:return
        index=len(nodes);node_ids[id(node)]=index;objects.append(node)
        item={'name':text(node.name),'parent':parent,'matrix':matrix(node.get_transform()),'visible':not bool(node.flags&1)};nodes.append(item)
        children=list(getattr(node,'children',[]))
        if isinstance(node,N.NiLODNode):children=children[:1]
        for child in children:
            if child:visit(child,index)
    for root in data.roots:visit(root)
    def texture(name):
        if name not in texture_cache:
            image=resources.image(name,N).convert('RGBA');stream=io.BytesIO();image.save(stream,format='PNG')
            texture_cache[name]={'image':'data:image/png;base64,'+base64.b64encode(stream.getvalue()).decode('ascii'),'width':image.width,'height':image.height,'source':resources.origin(name)}
        return name
    for index,source in enumerate(objects):
        if not isinstance(source,N.NiTriBasedGeom) or not source.data:continue
        geo=source.data;verts=np.array([v.as_tuple() for v in geo.vertices],dtype=np.float32);indices=np.array(list(geo.get_triangles()),dtype=np.uint32).reshape(-1)
        if not len(verts) or not len(indices):continue
        mesh={'position':array(verts),'index':array(indices,'<u4'),'vertexCount':len(verts),'material':{'color':[1,1,1],'alpha':1,'alphaTest':False}}
        if len(geo.normals)==len(verts):mesh['normal']=array([v.as_tuple() for v in geo.normals])
        if len(geo.uv_sets):mesh['uv']=array([[v.u,v.v] for v in geo.uv_sets[0]])
        candidates=[text(p.base_texture.source.file_name) for p in source.properties
                    if isinstance(p,N.NiTexturingProperty) and p.has_base_texture and p.base_texture.source]
        # 一些模型重复挂接队伍染色属性；它不是主贴图，不覆盖前面的真实车体纹理。
        ordinary=[name for name in candidates if Path(name.replace('\\','/')).name.lower()!='teamcolor.bmp']
        if ordinary:
            if resources.resolve(ordinary[0]):
                mesh['material']['texture']=texture(ordinary[0])
            else:
                mesh['material']['missingTexture']=ordinary[0]
                warnings.append({'type':'missing-texture','mesh':text(source.name),'texture':ordinary[0],'reason':'原游戏贴图文件缺失，保留网格与原材质颜色'})
        elif candidates:
            # 仅有运行时队伍色的面使用中性蓝灰材质，不生成不存在的原图文件。
            mesh['material']['teamColor']=[.36,.48,.55]
            warnings.append({'mesh':text(source.name),'reason':'使用中性队伍色替代游戏运行时teamcolor.bmp'})
        for prop in source.properties:
            if isinstance(prop,N.NiMaterialProperty):
                color=[float(prop.diffuse_color.r),float(prop.diffuse_color.g),float(prop.diffuse_color.b)]
                if max(color)>.01:mesh['material']['color']=color
                mesh['material']['alpha']=float(prop.alpha)
            if isinstance(prop,N.NiAlphaProperty):mesh['material']['alphaTest']=True
        if mesh['material'].get('teamColor'):
            mesh['material']['color']=mesh['material']['teamColor']
        if source.skin_instance:
            skin=source.skin_instance;weights=[]
            for bone,bone_data in zip(skin.bones,skin.data.bone_list):
                if id(bone) not in node_ids:continue
                pairs=[(int(w.index),float(w.weight)) for w in bone_data.vertex_weights if w.weight>0]
                if pairs:weights.append({'node':node_ids[id(bone)],'offset':matrix(bone_data.get_transform()),'indices':array([p[0] for p in pairs],'<u4'),'weights':array([p[1] for p in pairs])})
            mesh['skin']={'root':node_ids.get(id(skin.skeleton_root),0),'offset':matrix(skin.data.get_transform()),'bones':weights}
        nodes[index]['mesh']=mesh;mesh_count+=1;triangles+=len(indices)//3
    if not mesh_count:raise ValueError('原文件没有可展示的三角网格')
    names={}
    for i,node in enumerate(nodes):names.setdefault(node['name'].lower(),[]).append(i)
    actions=[];embedded=[];embedded_time=0
    for index,node in enumerate(objects):
        controller=getattr(node,'controller',None);seen=set()
        while controller and id(controller) not in seen:
            seen.add(id(controller));interpolator=getattr(controller,'interpolator',None)
            track=track_data(getattr(controller,'data',None) or getattr(interpolator,'data',None))
            if track:
                embedded.append({'nodes':[index],'target':text(node.name),**track})
                for group in track.values():
                    for g in (group if isinstance(group,list) else [group]):
                        if g:embedded_time=max(embedded_time,max(k['t'] for k in g['keys'] if math.isfinite(k['t'])))
            controller=getattr(controller,'next_controller',None)
    if embedded and any(changing({k:v for k,v in t.items() if k not in ['nodes','target']}) for t in embedded):
        actions.append({'id':'Embedded','label':'模型自带动作','state':'Embedded','duration':max(.1,min(embedded_time,180)), 'tracks':embedded,'events':[],'source':resources.origin(model)})
    for action in entry['actions']:
        if not action['available']:continue
        try:
            animation=read_nif(resources.read(action['file']),N);tracks=[];max_time=0
            for sequence in animation.roots:
                for link in getattr(sequence,'controlled_blocks',[]):
                    target=text(getattr(link,'target_name','') or getattr(link,'node_name',''))
                    targets=names.get(target.lower(),[])
                    if not targets:continue
                    controller=getattr(link,'controller',None);interpolator=getattr(link,'interpolator',None) or getattr(controller,'interpolator',None)
                    animation_data=getattr(controller,'data',None) or getattr(interpolator,'data',None)
                    track=track_data(animation_data)
                    if not track:continue
                    for group in track.values():
                        for g in (group if isinstance(group,list) else [group]):
                            if g:max_time=max(max_time,max(k['t'] for k in g['keys'] if math.isfinite(k['t'])))
                    tracks.append({'nodes':targets,'target':target,**track})
            if tracks and any(changing({k:v for k,v in t.items() if k not in ['nodes','target']}) for t in tracks):
                duration=max(.001,min(max_time,180))
                label={'Takeoff':'起飞','TakeOff':'起飞','Landing':'降落'}.get(action['state'],action['label'])
                actions.append({'id':action['id'],'label':label,'state':action['state'],'duration':duration,'poseOnly':duration<.12,'tracks':tracks,'events':action['events'],'source':resources.origin(action['file'])})
        except Exception as error:warnings.append({'action':action['label'],'reason':str(error)[:160]})
    result={'schema':1,'unit':entry['unitId'],'name':entry['name'],'model':model,'modelSource':resources.origin(model),
            'sourceSha256':hashlib.sha256(raw).hexdigest(),'nifCompatibility':getattr(data,'ee2x_compatibility','standard'),'nodes':nodes,'textures':texture_cache,'actions':actions,'triangles':triangles,'meshCount':mesh_count,'warnings':warnings,
            'declaredActions':len(entry['actions']),'nativeSkinMeshes':sum(bool(n.get('mesh',{}).get('skin')) for n in nodes)}
    handle, stage_name = tempfile.mkstemp(dir=CACHE, suffix='.tmp')
    os.close(handle)
    stage = Path(stage_name)
    try:
        with gzip.open(stage,'wt',encoding='utf-8',compresslevel=6) as stream:json.dump(result,stream,ensure_ascii=False,separators=(',',':'),allow_nan=False)
        stage.replace(dest)
    finally:
        stage.unlink(missing_ok=True)
    metadata = {'url':'/__armory/assets/'+key,'actions':len(actions),'triangles':triangles,'skinMeshes':result['nativeSkinMeshes']}
    store(entry_id, variant, key, [*origins, *[t['source'] for t in texture_cache.values()]], metadata)
    print(json.dumps(metadata),flush=True)


if __name__=='__main__':
    try:export(sys.argv[1],sys.argv[2] if len(sys.argv)>2 else '')
    except Exception as error:print(json.dumps({'error':str(error)},ensure_ascii=False),file=sys.stderr);sys.exit(1)
