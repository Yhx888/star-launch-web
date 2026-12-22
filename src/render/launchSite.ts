import * as THREE from "three";

/** 地景全部以发射台中心为原点，跟随发射场一起淡出。 */
export function buildLaunchSite(site: THREE.Group, materials: THREE.Material[]): void {
  // 轴测投影烘进顶点。按遮挡关系提交面片，数百个栏杆、台阶和窗洞只需一次绘制。
  const vertices: number[] = [], colors: number[] = [];
  const rgb = new THREE.Color();
  const face = (tone: number, ...p: number[]) => {
    rgb.setHex(tone);
    for (let i = 4; i < p.length; i += 2) {
      vertices.push(p[0]!, p[1]!, 0, p[i - 2]!, p[i - 1]!, 0, p[i]!, p[i + 1]!, 0);
      for (let k = 0; k < 3; k++) colors.push(rgb.r, rgb.g, rgb.b);
    }
  };
  const line = (tone: number, x: number, y: number, u: number, v: number, w: number) => {
    const r = w * 0.5 / Math.hypot(u - x, v - y);
    const a = (v - y) * r, b = (x - u) * r;
    face(tone, x - a, y - b, x + a, y + b, u + a, v + b, u - a, v - b);
  };
  const disc = (tone: number, x: number, y: number, rx: number, ry: number, n = 24) => {
    for (let i = 0; i < n; i++) {
      const a = i * Math.PI * 2 / n, b = (i + 1) * Math.PI * 2 / n;
      face(tone, x, y, x + rx * Math.cos(a), y + ry * Math.sin(a), x + rx * Math.cos(b), y + ry * Math.sin(b));
    }
  };
  const ink = 0x24415c, dusk = 0x43677b, steel = 0x7196a0, cream = 0xfff0cd, gold = 0xffbb68;
  const coral = 0xe76152, rose = 0xb04450, light = 0xfffcdf;
  const block = (x: number, y: number, r: number, h: number, top: number, left: number, right: number) => {
    const k = r * 0.46;
    face(left, x-r,y, x,y-k, x,y-k-h, x-r,y-h);
    face(right, x,y-k, x+r,y, x+r,y-h, x,y-k-h);
    face(top, x-r,y, x,y+k, x+r,y, x,y-k);
  };
  const tree = (x: number, y: number, h: number) => {
    const w = h * 0.16;
    // 树影沿台面向内收，避免投到平台外的天空。
    const shade = x > 0 ? -w : w;
    face(0x779080, x-w*.45,y, x+w*.45,y, x+shade*1.68,y-.12, x+shade*1.4,y-.18);
    line(ink,x,y,x,y+h*.27,w*.35);
    face(0x246577,x,y+h*.15,x-w,y+h*.28,x-w*.7,y+h*.66,x,y+h);
    face(0x1a4d65,x,y+h*.15,x+w,y+h*.28,x+w*.7,y+h*.66,x,y+h);
    face(0x57b19c,x-w,y+h*.28,x-w*.7,y+h*.66,x,y+h);
  };
  const base = (x: number, y: number, r: number, h: number) => {
    disc(0x68c5ba, x, y-h, r*1.31, r*.58);
    // 打散的倒影紧贴水线，不随屏幕滚动。
    for (let i=0; i<8; i++) {
      const l = r*(.41+.054*(i%3)-.047*i);
      const u = x + Math.sin(i*5.38)*r*.15, v = y-h-r*(.49+.056*i);
      line(i%3===2 ? 0x86ccc0 : 0x367f8b,u-l,v,u+l*.74,v,.018*r);
    }
    for (let i=0; i<5; i++) {
      const a = x+r*(i*.22-.74), b = y-h-r*(.58+i*.052);
      line(i%2 ? 0x95ddc3 : 0x429a9c,a,b,a+r*(1.03-i*.156),b,.042);
    }
    disc(0x37979b, x, y-h, r*1.18, r*.53);
    disc(0x27667a, x, y-h, r*1.05, r*.478);
    block(x,y-.35,r*.96,h-.35,steel,0x34798b,0x235875);
    for (const side of [-1, 1]) for(let i=1;i<9;i++){
      const u = r*i/9;
      const t = y-(r-u)*.46-.38;
      line(side>0 ? ink : 0x28627c, x+side*u,t, x+side*u,t-h+.67,r*.052);
      line(side>0 ? steel : 0xaed5bd,x+side*u,t-.27,x+side*u,t-.55,r*.042);
    }
    block(x,y-.19,r+.05,.28,cream,0xe9986c,rose);
    block(x,y,r,.22,cream,0xffca97,0xbf8090);
  };
  const bridge = (x: number, y: number, side: number, spans: number, height: number) => {
    const w = 1.95, dy = w*.46;
    for (let i = 0; i < spans; i++) {
      const a = x+side*i*w, b = a+side*w, t = y-i*dy;
      const left = a-.36*side, right = b-.36*side;
      face(steel,a,t+.19,b,t-dy+.19,right,t-dy+.38,left,t+.38);
      face(cream,a,t,b,t-dy,b+side*.39,t-dy+.18,a+side*.39,t+.18);
      line(ink,a,t-.2,b,t-dy-.2,.28);
      for (let j=0;j<12;j++){
        const arch = (u: number) => t-.46-u*dy-1.15*(1-Math.sqrt(Math.max(0,1-(2*u-1)**2)));
        const u = j/12, v = (j+1)/12;
        face(side<0 ? 0xd6a199 : 0xffd5a7, a+side*w*u,t-dy*u, a+side*w*v,t-dy*v,
          a+side*w*v,arch(v), a+side*w*u,arch(u));
        line(side<0 ? dusk : 0xb3717b,a+side*w*u,arch(u),a+side*w*v,arch(v),.095);
      }
      disc(0x69b6ae,b,t-dy-height-.1,.71,.245);
      disc(0x30697b,b,t-dy-height-.1,.52,.19);
      block(b,t-dy,.29,height,cream,0xf6bf95,0x925c74);
      block(b,t-dy-height+.45,.38,.51,steel,dusk,ink);
      line(gold,a,t-.09,b,t-dy-.09,.063);
      for(let j=0;j<4;j++)line(cream,a+side*w*j/4,t-dy*j/4,a+side*w*j/4,t-dy*j/4+.25,.043);
      line(light,a,t+.25,b,t-dy+.25,.044);
      line(ink,b,t-dy,b,t-dy+.46,.075);
      disc(gold,b,t-dy+.46,.079,.079,8);
    }
  };

  // 帆船和倒影与码头同一尺度，离架后同步远去。
  const sail = (x: number, y: number, s: number) => {
    line(cream,x-2.6*s,y-.16*s,x+.85*s,y-.04*s,.052*s);
    for (let i=0; i<5; i++) {
      const w=(.66-.11*i)*s, v=y-(.21+i*.125)*s;
      line(i%2 ? 0xa2ddc6 : 0x467e8a,x-w,v,x+w*.8,v,.088*s);
    }
    face(ink,x-s,y+.19*s,x+s,y+.22*s,x+.52*s,y,x-.52*s,y);
    line(coral,x-s,y+.2*s,x+s,y+.23*s,.066*s);
    line(ink,x-.1*s,y+.18*s,x-.1*s,y+1.91*s,.052*s);
    face(coral,x-.1*s,y+1.91*s,x-.1*s,y+1.7*s,x-.61*s,y+1.75*s);
    face(light,x-.2*s,y+1.67*s,x-.86*s,y+.34*s,x-.2*s,y+.32*s);
    face(cream,x,y+1.49*s,x+.79*s,y+.32*s,x,y+.32*s);
    face(0xf6b981,x,y+1.49*s,x+.24*s,y+.32*s,x,y+.32*s);
  };
  sail(-18.4,-5.98,.88);
  sail(-14.16,-3.64,.47);
  sail(14.5,-2.69,.39);
  for(let i=0;i<71;i++){
    const y= -3.2-(i*31%107)*.09;
    const x= Math.sin(i*827.34)*(14+y*.71);
    line(i%4 ? 0xafe5cd : 0xffecbb,x,y,x+.15+(i%9)*.109,y,.025+(i%3)*.014);
  }
  base(0,-.55,5.1,5.5);
  block(0,-.49,4.9,.12,0xe7d0ae,cream,0xc89c8b);
  face(0xb9928c,-.4,-.56,.31,-.95,3.33,.28,2.97,.36);
  for (const x of [2.45,3.1,3.7,4.16]) tree(x,-.39,2.45-(x-2.45)*.83);
  for(let i=6;i<12;i++){
    const x= .32+i*.34, y=-2.49+x*.46;
    line(steel,x,y,x,y+.28,.049);
    if(i<11) line(rose,x,y+.29,x+.34,y+.446,.051);
  }
  for(let i=0;i<3;i++) tree(-4.2+i*.61,-.6,1.24+i*.36);
  // 隔热台和环形警戒线。
  block(0,-.21,2.7,.38,light,0xf6ae7d,rose);
  block(0,-.16,2.25,.08,dusk,ink,ink);
  disc(gold,0,-.1,1.5,.65);
  disc(ink,0,-.1,1.4,.595);
  disc(steel,0,0,1.03,.43);
  disc(ink,0,0,.79,.33);
  for(let i=0;i<6;i++)line(cream,.25+i*.375,-1.49+i*.17,.25+i*.375,-1.63+i*.17,.14);

  // 格构塔、检修层、斜撑及脐带臂。
  const tx=-2.37;
  block(tx,.08,1.03,.69,cream,steel,dusk);
  for (let i=0;i<6;i++){
    const y=i*1.14;
    line(rose,tx-.34,y+.14,tx+.61,y+1.21,.1);
    line(coral,tx-.61,y,tx+.34,y+1.14,.115);
    line(rose,tx+.34,y,tx-.61,y+1.14,.085);
    line(ink,tx-.6,y,tx+.36,y,.14);
    line(cream,tx-.6,y+.05,tx+.36,y+.05,.064);
  }
  for(const x of [tx-.61,tx+.35,tx+.62]) {
    line(rose,x,0,x,6.98,.196);
    line(coral,x-.033,0,x-.033,6.98,.129);
    line(0xffb37b,x-.09,0,x-.09,6.98,.034);
  }
  for(const y of [2.09,4.37,6.65]){
    line(dusk,tx+.4,y-.65,-.65,y,.14);
    line(ink,tx-.82,y,-.61,y,.243);
    line(cream,tx-.85,y+.059,-.61,y+.059,.127);
    line(gold,tx-.85,y+.25,-.61,y+.25,.042);
    for(let i=0;i<=7;i++)line(cream,tx-.8+i*.36,y+.1,tx-.8+i*.36,y+.26,.04);
    line(coral,-.61,y-.17,-.61,y+.22,.11);
  }
  block(tx,7.31,.88,.57,light,cream,0xd88d76);
  block(tx,7.21,.9,.23,dusk,0x307486,ink);
  block(tx,7.39,.95,.15,cream,coral,rose);
  line(ink,tx,7.35,tx,8.84,.069);
  line(cream,tx-.02,7.35,tx-.02,8.84,.03);
  face(coral,tx,8.65,tx-.91,8.36,tx,8.19);
  disc(gold,tx,8.85,.069,.069);
  for(const side of [-1,1]){
    bridge(side*2.5,-1.74,side,3,5);
    const x=side*8.44, y=-4.48;
    base(x,y,2.72,3.4);
    block(x,y+.1,2.4,.14,0x95c697,light,steel);
    for(let i=0;i<3;i++)tree(x+side*(.85+i*.56),y+.21-i*.33,2.21-i*.46);
    if(side>0){
      block(x-.35,y+1.69,1.53,1.8,light,0xffda9e,0xc5817b);
      block(x-.35,y+1.48,1.56,.38,ink,0x417890,ink);
      block(x-.35,y+1.87,1.66,.25,cream,coral,rose);
      disc(steel,x-.36,y+1.9,1.1,.47);
      // 观测穹顶的分瓣高光与狭缝。
      for(let i=0;i<12;i++){
        const a=i*Math.PI/12,b=(i+1)*Math.PI/12;
        face([0x276682,0x347b91,0x398d9c,0x54b0ac,0x7cd1bd,0xb6e1bf][Math.floor(i/2)]!,
          x-.36,y+1.88,x-.36+1.08*Math.cos(a),y+1.88+1.21*Math.sin(a),
          x-.36+1.08*Math.cos(b),y+1.88+1.21*Math.sin(b));
      }
      line(ink,x-.63,y+1.93,x-.24,y+3.08,.21);
      line(cream,x-.58,y+1.95,x-.2,y+3.05,.059);
      bridge(x+1.45,y-.55,1,4,3.45);
      // 近景栈桥在独立码头收尾，驾驶镜头拉远时也能看见桥头。
      const pier = x+9.25, deck = y-4.14;
      base(pier,deck,2.1,3.45);
      block(pier,deck+.04,1.95,.17,light,steel,dusk);
      block(pier,deck+1.07,1.07,1.04,cream,steel,dusk);
      block(pier,deck+1.29,1.21,.3,coral,coral,rose);
      for (const side of [-1,1]) {
        line(ink,pier+side*.43,deck+.57,pier+side*.43,deck+.26,.29);
        tree(pier+side*1.51,deck+.03,side>0 ? 1.67 : 1.14);
      }
      line(ink,pier,deck+1.41,pier,deck+2.45,.052);
      face(gold,pier,deck+2.41,pier-.6,deck+2.26,pier,deck+2.14);
    }else{
      block(x,y+2.38,.68,2.4,light,cream,0xbd7882);
      block(x,y+2.54,.91,.2,cream,coral,rose);
      block(x,y+3.38,.54,.88,light,gold,0xe17a52);
      block(x,y+3.56,.83,.23,coral,rose,ink);
      for (let i=0; i<3; i++) {
        line(ink,x-.37,y+.39+i*.58,x-.37,y+.61+i*.58,.15);
        line(rose,x+.31,y+.39+i*.58,x+.31,y+.61+i*.58,.15);
      }
      line(ink,x,y+3.6,x,y+4.05,.057);
      disc(light,x,y+4.06,.087,.087,8);
      for(let i=0;i<3;i++)block(x-.84-i*.42,y+.55,.32,.6,light,steel,dusk);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  const material = new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide
  });
  material.forceSinglePass = true;
  materials.push(material);
  const port = new THREE.Mesh(geo, material);
  port.position.z = 1;
  port.renderOrder = -2;
  site.add(port);
}
