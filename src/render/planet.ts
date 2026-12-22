import * as THREE from "three";

// 正交球面按同一投影圆裁切。从球心相对坐标取样，镜头靠近或换到地图时地貌不会随屏幕滑动。
const surface = `
  uniform float extent;
  uniform float opacity;
  varying vec2 p;
  float hash(vec2 q) {
    vec3 t = fract(q.xyx * vec3(.1031,.1030,.0973));
    t += dot(t,t.yzx + 33.33);
    return fract((t.x + t.y)*t.z);
  }
  // 三角形网格上插值，让山脊保留切面的边界。
  float field(vec2 q){
    q.x += q.y*.47;
    vec2 i=floor(q), f=fract(q);
    float a=hash(i), b=hash(i+vec2(1,0)), c=hash(i+vec2(0,1)), d=hash(i+1.);
    return a*(1.-max(f.x,f.y))+d*min(f.x,f.y)+b*max(f.x-f.y,0.)+c*max(f.y-f.x,0.);
  }
  float band(float lo,float hi,float v){
    float aa=min(.07,fwidth(v)*.72);
    return smoothstep(lo-aa,hi+aa,v);
  }
  #ifdef LUNAR
  uniform vec2 lander;
  float pit(vec2 q) {
    vec2 cell=floor(q);
    float seed=hash(cell);
    vec2 uv=(fract(q)-.33-.34*vec2(hash(cell+9.),hash(cell-7.)))/(.097+seed*.17);
    // 八面坑壁随岩层错开，背光内坡与向光外脊分开着色。
    vec2 a=abs(uv+vec2(.32*seed-.16,.09)*uv.yx);
    float r=max(max(a.x,a.y),.71*(a.x+a.y));
    float slope=clamp((uv.y-uv.x)*.78,-1.,1.);
    float ridge=band(.80,.87,r)-band(.94,1.03,r);
    float wall=band(.48,.55,r)-band(.78,.84,r);
    float floorShade=1.-band(.49,.56,r);
    return (.32+.68*seed)*(ridge*(.16+.54*slope)-wall*(.48+.61*slope)-floorShade*(.38+.20*slope));
  }
  #endif
  void main(){
    float depth=max(0.,1.-length(p));
    float z=sqrt(max(0.,1.-dot(p,p)));
    vec3 normal=vec3(p,z);
    float sun=dot(normal,vec3(-.64,.68,.36));
    float day=smoothstep(-.38,.77,sun);
    float atEdge=1.-smoothstep(0.,.083,depth);
    float nearView=1.-smoothstep(.05,.38,extent);
    float pixel=fwidth(p.x);
    vec3 color;
    #ifdef LUNAR
      vec2 q=p*3.3+vec2(.5,.3)*z;
      float basalt=field(q)+field(q*3.1)*.35+field(q*9.2)*.12;
      color=mix(vec3(.47,.46,.61),vec3(.84,.744,.68),day);
      color+=.063*band(.60,.61,basalt)+.041*band(.78,.79,basalt);
      color+=.16*pit(q*1.64)+.21*pit(q*3.86);
      if(nearView>0.){
        vec2 rock=p*238.+vec2(2.,4.)*z;
        float terrain=field(rock)*.7+field(rock*3.55)*.3;
        color+=nearView*(.22*(terrain-.54)+.145*pit(rock*1.56));
      }
      // 只绘制当前分辨率能辨认的月坑，贴近月面时用地表坐标消除球沿拉伸。
      float close=1.-smoothstep(.006,.046,extent);
      if(close>0.){
        vec2 regolith=p*4460.;
        float strata=field(regolith)+.36*field(regolith*2.8)+.2*field(regolith*11.);
        vec3 stone=mix(vec3(.43,.43,.57),vec3(.76,.666,.635),day);
        stone+=vec3(.081,.079,.061)*band(.65,.665,strata)+.058*band(.86,.87,strata)+.068*(strata-.75);
        stone+=.23*pit(regolith*1.82);
        float sampleSize=pixel*4460.;
        stone+=.17*pit(regolith*6.4)*(1.-smoothstep(.05,.19,sampleSize*6.4));
        float fine=1.-smoothstep(.05,.19,sampleSize*20.);
        if(fine>0.){
          float rock=field(regolith*37.);
          stone+=fine*(.095*pit(regolith*20.)+.06*band(.82,.85,rock)-.065*(1.-band(.11,.14,rock)));
        }
        // 使用飞船的真实月心方向。地图与高空时不画贴地阴影。
        float height=max(0.,length(lander)-1.)/extent;
        if(height<.08){
          vec2 n=normalize(lander);
          vec2 offset=(p-n)/extent;
          vec2 local=vec2(dot(offset,vec2(n.y,-n.x)),dot(offset,n));
          float foot=length((local+vec2(.004,.003))*vec2(42.,105.));
          float contact=(1.-smoothstep(.22,1.,foot))*(1.-smoothstep(0.,.08,height));
          stone=mix(stone,vec3(.22,.19,.32),.76*contact);
        }
        color=mix(color,stone,close);
      }
      color=mix(color,vec3(.29,.31,.48),.49*(1.-smoothstep(-.55,-.08,sun)));
      color+=vec3(.085,.089,.094)*atEdge*(1.-close);
    #else
      vec2 q=p*3.04+vec2(.22,-.31)*z;
      float land=field(q)+.4*field(q*2.9)+.16*field(q*8.8)+.074*field(q*21.);
      float reef=band(.81,.818,land);
      float coast=band(.861,.868,land);
      color=mix(vec3(.088,.34,.53),vec3(.16,.68,.71),day*.68+land*.25);
      color=mix(color,vec3(.28,.78,.74),reef*.76);
      vec3 island=mix(vec3(.38,.7,.54),vec3(.78,.806,.57),band(.95,.965,land));
      island+=.06*band(1.06,1.09,land);
      color=mix(color,island,coast);
      vec2 wind=vec2(p.x+sin(p.y*6.+z)*.22,p.y*2.7+p.x*.36+z*.35);
      float cloud=field(wind*4.)+.43*field(wind*9.)+.15*field(wind*19.);
      // 云底投影与夜岸灯群共用地形取样，缩到全图时灯群先隐去。
      float cloudBase=band(.87,.93,cloud)-band(.93,.95,cloud);
      color*=1.-.13*cloudBase;
      color=mix(color,vec3(.94,.96,.85),.63*band(.93,.95,cloud)+.25*band(1.07,1.08,cloud));
      if(nearView>0.){
        vec2 local=p*68.+vec2(.6,2.2)*z;
        float ridges=field(local)+field(local*3.6)*.4;
        vec3 coastal=mix(vec3(.08,.44,.62),vec3(.26,.72,.74),ridges);
        coastal+=.078*band(.64,.66,ridges)+.062*band(.89,.91,ridges);
        vec2 shelf=vec2(p.x+p.y*.38,depth*3.1+p.x*.17);
        float fog=field(shelf*78.)+.34*field(shelf*238.);
        coastal=mix(coastal,vec3(.83,.94,.88),.57*band(.85,.88,fog));
        // 云层按最窄方向的每像素采样跨度淡出，防止地图缩远后出现跳动的白点。
        float span=pixel*3.1;
        float detail=1.-smoothstep(.038,.20,span*640.);
        if(detail>0.){
          vec2 low=shelf*640.;
          float vapor=field(low)+.44*field(low*3.)+.18*field(low*7.);
          vec2 high=shelf*3390.;
          float mist=field(high)+.37*field(high*3.8);
          float close=1.-smoothstep(.04,.24,span*3390.);
          float clouds=mix(band(.86,.91,vapor),band(.82,.86,mist),close);
          coastal=mix(coastal,vec3(.93,.96,.86),clouds*.58*detail);
          coastal+=.052*band(.995,1.005,vapor)*detail;
        }
        color=mix(color,coastal,nearView);
      }
      color=mix(color*vec3(.4,.63,.81)+vec3(.01,.03,.13),color,smoothstep(-.53,.22,sun));
      float night=(1.-smoothstep(-.46,-.12,sun))*(1.-nearView)*(1.-smoothstep(.009,.021,pixel));
      if(night>0.){
        float towns=band(.77,.84,field(p*125.))*(coast-band(.93,.95,land));
        color+=vec3(.69,.43,.13)*towns*night*(1.-band(.86,.91,cloud));
      }
      float rim=1.-smoothstep(0.,min(.033,.09*extent),depth);
      color=mix(color,vec3(.43,.83,.87),atEdge*(.42-.34*nearView));
      color=mix(color,vec3(.93,1.,.87),rim*rim*.75);
    #endif
    gl_FragColor=vec4(color,opacity);
  }
`;

export function planet(radius: number, lunar: boolean) {
  const material = new THREE.ShaderMaterial({
    defines: lunar ? { LUNAR: 1 } : {},
    uniforms: {
      radius: { value: radius }, extent: { value: 1 }, opacity: { value: 1 },
      lander: { value: new THREE.Vector2(2, 2) }
    },
    vertexShader: `
      uniform float radius;
      varying vec2 p;
      void main(){
        p=position.xy/radius;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader: surface, transparent: !lunar
  });
  const disc = new THREE.Mesh(new THREE.CircleGeometry(radius, lunar ? 4096 : 8192), material);
  disc.renderOrder = -5;
  return disc;
}
