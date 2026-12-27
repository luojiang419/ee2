// 归一化CG画面布局，不是实际海域坐标或战术部署。
export const MAX_FLEET_SHIPS=12;
export const FLIGHT_GROUP_SIZE=4;
export const FLIGHT_GROUP_COUNT=3;
export const DECK_ROW_X=.78;
export const STATIC_DECK_PARKING=[{x:-.78,z:1.45},{x:-.78,z:2.55}];
export const CARRIER_STATIONS=[{x:0,z:0,name:'山东舰',mode:'ski-jump'},{x:-8.5,z:-8.5,name:'福建舰',mode:'catapult'}];
export const ESCORT_LAYOUT=[
  {type:'055a',x:-1,z:16,label:'055A驱逐舰'},
  {type:'055a',x:15,z:3,label:'055A驱逐舰'},
  {type:'055a',x:-21,z:-8,label:'055A驱逐舰'},
  {type:'054a',x:-14,z:6,label:'054A护卫舰'},
  {type:'054a',x:9,z:11,label:'054A护卫舰'},
  {type:'054a',x:-17,z:-20,label:'054A护卫舰'},
  {type:'054a',x:13,z:-11,label:'054A护卫舰'},
  {type:'054a',x:5,z:-22,label:'054A护卫舰'},
  {type:'054a',x:-6,z:-26,label:'054A护卫舰'},
  {type:'support',x:-13,z:-32,label:'补给舰'},
];
export const SHIP_DIMENSIONS={shandong:[3.2,2.8,11.3],fujian:[3.75,2.5,11.5],'055a':[.87,1.79,6.45],'054a':[.64,1.51,4.8],support:[1.18,1.82,7.7]};
