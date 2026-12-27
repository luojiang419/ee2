import * as THREE from 'three';

// 展示性的机械结构语言，服务于拆解观察；不表示99A真实内部工程布局。
export function createMechanicalDetailer(M,B){
  const {mesh,box,cylinder,rod,ring,convex}=B;
  const up=new THREE.Vector3(0,1,0);
  function annulus(g,material,outer,inner,height,p,rot=[0,0,0],segments=96){
    const b=Math.min(.008,height*.15,(outer-inner)*.12),h=height/2;
    const profile=[[inner+b,-h],[outer-b,-h],[outer,-h+b],[outer,h-b],[outer-b,h],[inner+b,h],[inner,h-b],[inner,-h+b],[inner+b,-h]].map(v=>new THREE.Vector2(...v));
    return mesh(g,new THREE.LatheGeometry(profile,segments),material,p,rot);
  }
  function fastener(g,p,n=[0,1,0],radius=.026){
    const axis=new THREE.Vector3(...n),q=new THREE.Quaternion().setFromUnitVectors(up,axis);
    for(const [mat,r,h,d,segments]of [[M.machined,radius*1.55,.009,-.014,16],[M.cutEdge,radius,.025,.002,6],[M.grease,radius*.4,.003,.016,6]]){
      const at=new THREE.Vector3(...p).addScaledVector(axis,d);
      const o=cylinder(g,mat,r,h,at.toArray(),[0,0,0],segments);o.quaternion.copy(q);
    }
  }
  function weldLine(g,a,b,radius=.009){
    rod(g,M.weld,a,b,radius,8);
    const av=new THREE.Vector3(...a),bv=new THREE.Vector3(...b),direction=bv.clone().sub(av),length=direction.length();
    const n=Math.max(2,Math.floor(length/.033));
    for(let i=0;i<n;i++){
      const at=av.clone().addScaledVector(direction,(i+.5)/n);
      const bead=mesh(g,new THREE.SphereGeometry(radius*1.32,5,3),M.weld,at.toArray());bead.scale.set(1,.6,1.25);
    }
  }
  function hose(g,points,r=.018,mat=M.rubber){
    const curve=new THREE.CatmullRomCurve3(points.map(p=>new THREE.Vector3(...p)));
    return mesh(g,new THREE.TubeGeometry(curve,22,r,8,false),mat);
  }
  function pad(g,s,p){
    box(g,M.castSteel,s,p,[0,0,0],.02);
    box(g,M.machined,[s[0]*.9,.018,s[2]*.9],[p[0],p[1]+s[1]/2+.008,p[2]],[0,0,0],.003);
    for(let x of [-1,1])for(let z of [-1,1])fastener(g,[p[0]+x*s[0]*.28,p[1]+s[1]/2+.035,p[2]+z*s[2]*.28],[0,1,0],.019);
  }
  function hull(g){
    // 舱底肋板与两条纵向箱梁，有深度的开口代替大块平面。
    box(g,M.innerPrimer,[2.37,.035,6.0],[0,.585,-.08],[0,0,0],.008);
    for(let side of [-1,1]){
      box(g,M.castSteel,[.12,.23,5.95],[side*1.035,.75,-.1],[0,0,0],.014);
      box(g,M.cutEdge,[.2,.026,5.95],[side*1.035,.88,-.1],[0,0,0],.005);
      box(g,M.cutEdge,[.075,.045,6.11],[side*1.335,1.3,-.07],[0,0,0],.004);
      box(g,M.innerPrimer,[.06,.44,5.8],[side*1.29,1.03,-.07],[0,0,side*-.16],.005);
      weldLine(g,[side*1.13,.604,-3.02],[side*1.13,.604,2.93]);
      weldLine(g,[side*1.305,1.27,-3.04],[side*1.305,1.27,2.88]);
      for(let i=0;i<13;i++)fastener(g,[side*1.335,1.334,-2.9+i*.465],[0,1,0],.023);
      for(let i=0;i<6;i++){
        const z=-2.29+i*.9;
        box(g,M.castSteel,[.18,.26,.28],[side*1.15,.86,z],[0,0,0],.028);
        cylinder(g,M.machined,.09,.16,[side*1.28,.89,z],[0,0,Math.PI/2],24);
        annulus(g,M.cutEdge,.135,.08,.025,[side*1.38,.89,z],[0,0,Math.PI/2],32);
        for(let k=0;k<4;k++){const a=k*Math.PI/2;fastener(g,[side*1.405,.89+Math.cos(a)*.105,z+Math.sin(a)*.105],[side,0,0],.019);}
      }
      // 沿舱侧布置的管路和固定卡箍；拐弯处用真实曲线截面。
      hose(g,[[side*1.16,1.14,-2.7],[side*1.19,1.17,-1.65],[side*1.16,1.15,0],[side*1.17,1.11,1.7],[side*.91,1.04,2.6]],.021);
      for(let i=0;i<8;i++){box(g,M.cutEdge,[.09,.055,.035],[side*1.17,1.165,-2.35+i*.62],[0,0,0],.004);fastener(g,[side*1.23,1.185,-2.35+i*.62],[0,1,0],.015);}
    }
    for(let i=0;i<6;i++){
      const z=-2.29+i*.9;
      cylinder(g,M.machined,.045,2.3,[0,.69,z],[0,0,Math.PI/2],20);
      box(g,M.innerPrimer,[2.32,.08,.08],[0,.62,z-.14],[0,0,0],.005);
      for(let side of [-1,1])pad(g,[.21,.11,.23],[side*.83,.74,z]);
    }
    for(let z of [-1.1,1.12]){
      box(g,M.castSteel,[2.43,.17,.13],[0,.98,z],[0,0,0],.012);
      box(g,M.cutEdge,[2.43,.025,.22],[0,1.08,z],[0,0,0],.004);
      for(let x of [-1,-.5,.5,1])fastener(g,[x,1.115,z],[0,1,0],.022);
    }
    // 炮塔座下方承载环及支撑肋。
    annulus(g,M.castSteel,.88,.72,.115,[0,1.15,0]);
    annulus(g,M.machined,.87,.755,.022,[0,1.22,0]);
    for(let i=0;i<16;i++){
      const a=i/16*Math.PI*2,x=Math.sin(a)*.83,z=Math.cos(a)*.83;
      fastener(g,[x,1.248,z],[0,1,0],.022);
      if(i%2===0){const a0=[Math.sin(a)*.73,.71,Math.cos(a)*.73],a1=[Math.sin(a)*.91,1.09,Math.cos(a)*.91];rod(g,M.castSteel,a0,a1,.032,8);}
    }
    // 后舱动力模块：分型壳体、散热鳍片、管线与接头形成可读密度。
    box(g,M.castSteel,[1.28,.38,1.45],[0,.98,-2.18],[0,0,0],.07);
    box(g,M.grease,[1.3,.035,1.47],[0,1.07,-2.18],[0,0,0],.02);
    for(let s of [-1,1]){
      box(g,M.castSteel,[.48,.23,1.31],[s*.37,1.19,-2.18],[0,0,s*-.18],.045);
      for(let j=0;j<15;j++)box(g,M.cutEdge,[.46,.024,.025],[s*.37,1.321,-2.79+j*.087],[0,0,s*-.18],.003);
      for(let j=0;j<6;j++){
        const z=-2.7+j*.205;
        fastener(g,[s*.5,1.34,z],[0,1,0],.019);
        hose(g,[[s*.29,1.31,z],[s*.77,1.22,z],[s*.83,.99,z-.09]],.014);
        cylinder(g,M.machined,.028,.06,[s*.8,1.05,z-.08],[0,0,s*-.4],12);
      }
      pad(g,[.18,.12,.26],[s*.79,.82,-2.55]);
      pad(g,[.18,.12,.26],[s*.79,.82,-1.85]);
    }
    box(g,M.black,[1.62,.29,.17],[0,1.07,-3.05],[0,0,0],.012);
    for(let j=0;j<34;j++)box(g,M.cutEdge,[.016,.265,.13],[-.78+j*.047,1.07,-3.05],[0,0,0],0);
    cylinder(g,M.castSteel,.21,.48,[0,1.02,-1.28],[Math.PI/2,0,0],40);
    annulus(g,M.machined,.225,.11,.045,[0,1.02,-1.02],[Math.PI/2,0,0],48);
    for(let side of [-1,1])hose(g,[[side*.58,1.19,-2.7],[side*.87,1.24,-2.8],[side*.93,1.18,-2.2],[side*.76,1.08,-1.53]],.04);
    // 前舱横向连接壳和带检修盖的舱底。
    cylinder(g,M.castSteel,.18,1.65,[0,.98,2.38],[0,0,Math.PI/2],40);
    for(let s of [-1,1]){
      annulus(g,M.machined,.21,.11,.05,[s*.8,.98,2.38],[0,0,Math.PI/2],40);
      box(g,M.innerPrimer,[.62,.065,.84],[s*.48,.7,1.77],[0,0,0],.018);
      for(let x of [-1,1])for(let z of [-1,1])fastener(g,[s*.48+x*.24,.747,1.77+z*.34],[0,1,0],.018);
    }
  }
  function deck(g){
    for(let side of [-1,1]){
      box(g,M.cutEdge,[.05,.075,6.05],[side*1.405,1.322,-.04],[0,0,0],.004);
      box(g,M.innerPrimer,[.1,.15,5.65],[side*1.25,1.225,-.14],[0,0,0],.012);
      weldLine(g,[side*1.34,1.307,-3.02],[side*1.34,1.307,2.35]);
      for(let j=0;j<9;j++){
        const z=-2.83+j*.64;
        fastener(g,[side*1.405,1.382,z],[0,1,0],.026);
        box(g,M.castSteel,[.25,.11,.11],[side*1.18,1.25,z],[0,0,0],.01);
      }
      for(let z of [-2.9,2.13]){
        box(g,M.castSteel,[.16,.07,.27],[side*1.12,1.7,z],[0,0,0],.02);
        ring(g,M.machined,.065,.02,[side*1.12,1.785,z],[0,0,0]);
      }
    }
    for(let z of [-2.9,-2,-1.03,1.02,1.9]){
      box(g,M.innerPrimer,[2.4,.11,.065],[0,1.232,z],[0,0,0],.008);
      for(let x of [-.8,0,.8])fastener(g,[x,1.17,z],[0,-1,0],.02);
    }
    annulus(g,M.castSteel,.96,.775,.125,[0,1.715,0]);
    annulus(g,M.machined,.947,.79,.024,[0,1.793,0]);
    annulus(g,M.grease,.845,.8,.025,[0,1.807,0]);
    annulus(g,M.cutEdge,.96,.93,.02,[0,1.811,0]);
    for(let i=0;i<48;i++){
      const a=i/48*Math.PI*2;
      const x=Math.sin(a),z=Math.cos(a);
      if(i%2===0)fastener(g,[x*.904,1.833,z*.904],[0,1,0],.019);
      cylinder(g,M.machined,.025,.055,[x*.82,1.811,z*.82],[0,a,Math.PI/2],12);
      // 齿圈的每一齿有独立厚度。
      box(g,M.machined,[.035,.055,.032],[x*.785,1.747,z*.785],[0,a,0],.002);
    }
    // 发动机舱盖的筋与锁紧螺钉，完成态只增加克制的接缝细节。
    for(let z of [-3.12,-1.69])for(let x of [-1.0,-.6,0,.6,1.0])fastener(g,[x,1.69,z],[0,1,0],.019);
    weldLine(g,[-1.2,1.669,-1.61],[1.2,1.669,-1.61],.007);
  }
  function wheel(g,side){
    for(let i=0;i<6;i++){
      const z=-2.29+i*.9;
      cylinder(g,M.machined,.079,.4,[side*1.235,.69,z],[0,0,Math.PI/2],24);
      annulus(g,M.castSteel,.23,.09,.1,[side*1.328,.69,z],[0,0,Math.PI/2],48);
      annulus(g,M.machined,.155,.079,.018,[side*1.25,.69,z],[0,0,Math.PI/2],40);
      annulus(g,M.grease,.108,.078,.03,[side*1.2,.69,z],[0,0,Math.PI/2],32);
      for(let k=0;k<8;k++){
        const a=k/8*Math.PI*2;
        fastener(g,[side*1.26,.69+Math.cos(a)*.19,z+Math.sin(a)*.19],[-side,0,0],.02);
        cylinder(g,M.black,.045,.008,[side*1.318,.69+Math.cos(a)*.31,z+Math.sin(a)*.31],[0,0,Math.PI/2],16);
      }
      // 内侧加强辐条，压铸轮辋与磨亮轴颈形成材质对照。
      for(let k=0;k<8;k++){
        const a=k/8*Math.PI*2;
        rod(g,M.castSteel,[side*1.327,.69+Math.cos(a)*.16,z+Math.sin(a)*.16],[side*1.327,.69+Math.cos(a)*.37,z+Math.sin(a)*.37],.024,6);
      }
    }
  }
  function skirt(g,side){
    for(let i=0;i<7;i++){
      const z=-2.65+i*.89,inner=side*1.851;
      box(g,M.innerPrimer,[.045,.47,.77],[inner,1.19,z],[0,0,side*.05],.008);
      for(let edge of [-1,1]){
        box(g,M.castSteel,[.065,.05,.78],[inner-side*.03,1.19+edge*.21,z],[0,0,0],.004);
        box(g,M.castSteel,[.065,.41,.035],[inner-side*.03,1.19,z+edge*.35],[0,0,0],.004);
      }
      rod(g,M.castSteel,[inner-side*.045,1.01,z-.33],[inner-side*.045,1.37,z+.33],.018,6);
      for(let k of [-1,1])fastener(g,[inner-side*.07,1.37,z+k*.26],[-side,0,0],.024);
      cylinder(g,M.machined,.042,.16,[side*1.83,1.48,z],[Math.PI/2,0,0],20);
      box(g,M.castSteel,[.2,.16,.11],[side*1.75,1.44,z],[0,0,0],.012);
      weldLine(g,[inner-side*.035,.99,z-.32],[inner-side*.035,.99,z+.32],.006);
    }
  }
  function turret(g){
    annulus(g,M.castSteel,.9,.67,.17,[0,-.045,0]);
    annulus(g,M.machined,.885,.69,.025,[0,-.144,0]);
    annulus(g,M.grease,.765,.69,.025,[0,-.17,0]);
    annulus(g,M.cutEdge,.735,.67,.12,[0,-.21,0]);
    // 下探的吊篮骨架在分离时可见，合拢后完整收进车体。
    annulus(g,M.castSteel,.61,.54,.075,[0,-.56,0]);
    for(let i=0;i<24;i++){
      const a=i/24*Math.PI*2,x=Math.sin(a),z=Math.cos(a);
      fastener(g,[x*.818,-.17,z*.818],[0,-1,0],.023);
      box(g,M.machined,[.032,.05,.04],[x*.69,-.22,z*.69],[0,a,0],.002);
      if(i%3===0){rod(g,M.castSteel,[x*.59,-.52,z*.59],[x*.67,-.13,z*.67],.019,8);}
    }
    cylinder(g,M.castSteel,.18,.3,[.4,-.36,-.37],[0,0,0],32);
    cylinder(g,M.machined,.125,.06,[.4,-.53,-.37],[0,0,0],24);
    hose(g,[[-.55,-.09,-.5],[-.48,-.35,-.57],[.08,-.44,-.57],[.38,-.3,-.42]],.022);
    for(let side of [-1,1]){
      weldLine(g,[side*1.03,.852,-1.51],[side*1.14,.928,.42],.008);
      weldLine(g,[side*.44,.874,1.23],[side*1.14,.993,.55],.008);
      for(let z of [-1.23,-.81,-.38,.05])fastener(g,[side*1.095,.93,z],[0,1,0],.019);
      pad(g,[.22,.045,.18],[side*.92,.91,-1.35]);
      ring(g,M.cutEdge,.055,.016,[side*.92,1.0,-1.35],[0,0,0]);
    }
  }
  function gun(g){
    // 后部机构的厚壁壳、连接法兰和导向杆，替代孤立的方形炮盾。
    box(g,M.castSteel,[.52,.41,.63],[0,-.01,-.48],[0,0,0],.035);
    box(g,M.grease,[.54,.025,.64],[0,.09,-.48],[0,0,0],.008);
    box(g,M.cutEdge,[.43,.055,.45],[0,.225,-.5],[0,0,0],.008);
    for(let x of [-1,1])for(let z of [-1,1])fastener(g,[x*.16,.265,-.5+z*.16],[0,1,0],.022);
    cylinder(g,M.machined,.1,1.02,[0,0,-.04],[0,0,Math.PI/2],40);
    for(let side of [-1,1]){
      annulus(g,M.machined,.16,.085,.06,[side*.5,0,-.04],[0,0,Math.PI/2],48);
      annulus(g,M.grease,.115,.083,.025,[side*.54,0,-.04],[0,0,Math.PI/2],40);
      cylinder(g,M.castSteel,.066,.81,[side*.245,.19,.12],[Math.PI/2,0,0],24);
      cylinder(g,M.machined,.036,.4,[side*.245,.19,.6],[Math.PI/2,0,0],24);
      annulus(g,M.cutEdge,.083,.036,.035,[side*.245,.19,.39],[Math.PI/2,0,0],32);
      for(let j=0;j<4;j++)fastener(g,[side*.382,.14,-.21+j*.15],[side,0,0],.018);
      hose(g,[[side*.24,.16,-.53],[side*.36,.25,-.31],[side*.34,.3,.16],[side*.24,.25,.36]],.014);
    }
    annulus(g,M.castSteel,.235,.152,.085,[0,0,.82],[Math.PI/2,0,0],64);
    annulus(g,M.machined,.23,.16,.018,[0,0,.871],[Math.PI/2,0,0],64);
    for(let j=0;j<12;j++){const a=j/12*Math.PI*2;fastener(g,[Math.sin(a)*.201,Math.cos(a)*.201,.89],[0,0,1],.014);}
    // 套筒连接处的接触带和热套环。
    for(let z of [1.12,1.62,2.12,3.12,3.62])annulus(g,M.machined,.143,.127,.018,[0,0,z],[Math.PI/2,0,0],48);
  }
  return {annulus,fastener,weldLine,hull,deck,wheel,skirt,turret,gun};
}
