'use strict';
// ---------------------------------------------------------------------------
//  Küçük WebGL2 motoru: matematik, mesh üreticiler, shader'lar, render hattı
//  (PBR ışık + PCSS yumuşak gölge + HDR + bloom + ACES + vinyet + film greni)
// ---------------------------------------------------------------------------

const M4 = {
  ident() { const m = new Float32Array(16); m[0] = m[5] = m[10] = m[15] = 1; return m; },
  mul(a, b) {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
      let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s;
    }
    return o;
  },
  persp(fovy, asp, n, f) {
    const t = 1 / Math.tan(fovy / 2), o = new Float32Array(16);
    o[0] = t / asp; o[5] = t; o[10] = (f + n) / (n - f); o[11] = -1; o[14] = 2 * f * n / (n - f); return o;
  },
  lookAt(e, c, u) {
    let zx = e[0] - c[0], zy = e[1] - c[1], zz = e[2] - c[2]; let l = Math.hypot(zx, zy, zz); zx /= l; zy /= l; zz /= l;
    let xx = u[1] * zz - u[2] * zy, xy = u[2] * zx - u[0] * zz, xz = u[0] * zy - u[1] * zx; l = Math.hypot(xx, xy, xz); xx /= l; xy /= l; xz /= l;
    const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
    return new Float32Array([xx, yx, zx, 0, xy, yy, zy, 0, xz, yz, zz, 0,
      -(xx * e[0] + xy * e[1] + xz * e[2]), -(yx * e[0] + yy * e[1] + yz * e[2]), -(zx * e[0] + zy * e[1] + zz * e[2]), 1]);
  },
  T(x, y, z) { const m = M4.ident(); m[12] = x; m[13] = y; m[14] = z; return m; },
  S(s) { const m = M4.ident(); m[0] = m[5] = m[10] = s; return m; },
  RX(a) { const m = M4.ident(), c = Math.cos(a), s = Math.sin(a); m[5] = c; m[6] = s; m[9] = -s; m[10] = c; return m; },
  RY(a) { const m = M4.ident(), c = Math.cos(a), s = Math.sin(a); m[0] = c; m[2] = -s; m[8] = s; m[10] = c; return m; },
  RZ(a) { const m = M4.ident(), c = Math.cos(a), s = Math.sin(a); m[0] = c; m[1] = s; m[4] = -s; m[5] = c; return m; },
  chain(...ms) { return ms.reduce((a, b) => M4.mul(a, b)); },
  xf(m, x, y, z, w = 1) {
    return [m[0] * x + m[4] * y + m[8] * z + m[12] * w, m[1] * x + m[5] * y + m[9] * z + m[13] * w,
      m[2] * x + m[6] * y + m[10] * z + m[14] * w, m[3] * x + m[7] * y + m[11] * z + m[15] * w];
  },
  invert(m) {
    const a = m, o = new Float32Array(16);
    const b00 = a[0] * a[5] - a[1] * a[4], b01 = a[0] * a[6] - a[2] * a[4], b02 = a[0] * a[7] - a[3] * a[4],
      b03 = a[1] * a[6] - a[2] * a[5], b04 = a[1] * a[7] - a[3] * a[5], b05 = a[2] * a[7] - a[3] * a[6],
      b06 = a[8] * a[13] - a[9] * a[12], b07 = a[8] * a[14] - a[10] * a[12], b08 = a[8] * a[15] - a[11] * a[12],
      b09 = a[9] * a[14] - a[10] * a[13], b10 = a[9] * a[15] - a[11] * a[13], b11 = a[10] * a[15] - a[11] * a[14];
    let d = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06; if (!d) return M4.ident(); d = 1 / d;
    o[0] = (a[5] * b11 - a[6] * b10 + a[7] * b09) * d; o[1] = (a[2] * b10 - a[1] * b11 - a[3] * b09) * d;
    o[2] = (a[13] * b05 - a[14] * b04 + a[15] * b03) * d; o[3] = (a[10] * b04 - a[9] * b05 - a[11] * b03) * d;
    o[4] = (a[6] * b08 - a[4] * b11 - a[7] * b07) * d; o[5] = (a[0] * b11 - a[2] * b08 + a[3] * b07) * d;
    o[6] = (a[14] * b02 - a[12] * b05 - a[15] * b01) * d; o[7] = (a[8] * b05 - a[10] * b02 + a[11] * b01) * d;
    o[8] = (a[4] * b10 - a[5] * b08 + a[7] * b06) * d; o[9] = (a[1] * b08 - a[0] * b10 - a[3] * b06) * d;
    o[10] = (a[12] * b04 - a[13] * b02 + a[15] * b00) * d; o[11] = (a[9] * b02 - a[8] * b04 - a[11] * b00) * d;
    o[12] = (a[5] * b07 - a[4] * b09 - a[6] * b06) * d; o[13] = (a[0] * b09 - a[1] * b07 + a[2] * b06) * d;
    o[14] = (a[13] * b01 - a[12] * b03 - a[14] * b00) * d; o[15] = (a[8] * b03 - a[9] * b01 + a[10] * b00) * d;
    return o;
  },
};

// ------------------------------- Geometri ----------------------------------
const Geo = {
  plane(w, h, sx = 1, sy = 1) {
    const pos = [], nrm = [], uv = [], idx = [];
    for (let j = 0; j <= sy; j++) for (let i = 0; i <= sx; i++) {
      const u = i / sx, v = j / sy;
      pos.push((u - .5) * w, (v - .5) * h, 0); nrm.push(0, 0, 1); uv.push(u, v);
    }
    for (let j = 0; j < sy; j++) for (let i = 0; i < sx; i++) {
      const a = j * (sx + 1) + i, b = a + 1, c = a + sx + 1, d = c + 1; idx.push(a, b, d, a, d, c);
    }
    return { pos, nrm, uv, idx };
  },
  box(w, h, d) {
    const pos = [], nrm = [], uv = [], idx = [];
    const F = [[[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 1, 0], [0, 0, -1]], [[0, 1, 0], [0, 0, 1], [1, 0, 0]],
      [[0, -1, 0], [0, 0, -1], [1, 0, 0]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]]];
    const hs = [w / 2, h / 2, d / 2];
    for (const [n, u, v] of F) {
      const b = pos.length / 3;
      for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        for (let k = 0; k < 3; k++) pos.push((n[k] + u[k] * su + v[k] * sv) * hs[k]);
        nrm.push(...n); uv.push((su + 1) / 2, (sv + 1) / 2);
      }
      // yön kontrolü: (u x v) n ile aynı yönde olmalı
      const cx = u[1] * v[2] - u[2] * v[1], cy = u[2] * v[0] - u[0] * v[2], cz = u[0] * v[1] - u[1] * v[0];
      if (cx * n[0] + cy * n[1] + cz * n[2] > 0) idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
      else idx.push(b, b + 2, b + 1, b, b + 3, b + 2);
    }
    return { pos, nrm, uv, idx };
  },
  // profil: [[r, z], ...] — Z ekseni etrafında döndürülür
  lathe(prof, seg = 32) {
    const pos = [], nrm = [], uv = [], idx = [], n = prof.length;
    const pn = prof.map((p, i) => {
      const a = prof[Math.max(0, i - 1)], b = prof[Math.min(n - 1, i + 1)];
      let dr = b[0] - a[0], dz = b[1] - a[1]; const l = Math.hypot(dr, dz) || 1; return [dz / l, -dr / l];
    });
    for (let s = 0; s <= seg; s++) {
      const t = s / seg * Math.PI * 2, c = Math.cos(t), sn = Math.sin(t);
      for (let i = 0; i < n; i++) {
        const [r, z] = prof[i], [nr, nz] = pn[i];
        pos.push(r * c, r * sn, z); nrm.push(nr * c, nr * sn, nz); uv.push(s / seg, i / (n - 1));
      }
    }
    for (let s = 0; s < seg; s++) for (let i = 0; i < n - 1; i++) {
      const a = s * n + i, b = a + n; idx.push(a, b, b + 1, a, b + 1, a + 1);
    }
    return { pos, nrm, uv, idx };
  },
  sphereProf(r, zc, k = 16) {
    const p = []; for (let i = 0; i <= k; i++) { const a = -Math.PI / 2 + Math.PI * i / k; p.push([Math.cos(a) * r, zc + Math.sin(a) * r]); }
    p[0][0] = 0; p[k][0] = 0; return p;
  },
  // ip: noktalar boyunca tüp
  tube(pts, r, rs = 7) {
    const pos = [], nrm = [], uv = [], idx = [], n = pts.length; let L = 0;
    for (let i = 0; i < n; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
      let tx = b[0] - a[0], ty = b[1] - a[1], tz = b[2] - a[2]; const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
      // N = z ekseninin T'ye dik bileşeni, B = T x N
      let nx = -tz * tx, ny = -tz * ty, nz = 1 - tz * tz; const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
      const bx = ty * nz - tz * ny, by = tz * nx - tx * nz, bz = tx * ny - ty * nx;
      if (i > 0) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]);
      for (let j = 0; j <= rs; j++) {
        const t = j / rs * Math.PI * 2, c = Math.cos(t), s = Math.sin(t);
        const ox = nx * c + bx * s, oy = ny * c + by * s, oz = nz * c + bz * s;
        pos.push(pts[i][0] + ox * r, pts[i][1] + oy * r, pts[i][2] + oz * r); nrm.push(ox, oy, oz); uv.push(L, j / rs);
      }
    }
    for (let i = 0; i < n - 1; i++) for (let j = 0; j < rs; j++) {
      const a = i * (rs + 1) + j, b = a + rs + 1; idx.push(a, b, b + 1, a, b + 1, a + 1);
    }
    return { pos, nrm, uv, idx };
  },
};

// ------------------------------- Shader'lar --------------------------------
const GLSL_NOISE = `
float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
vec2 h22(vec2 p){ return fract(sin(vec2(dot(p,vec2(127.1,311.7)),dot(p,vec2(269.5,183.3))))*43758.5453); }
float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }
float fbm(vec2 p){ float s=0., a=.5; for(int i=0;i<5;i++){ s+=a*vnoise(p); p=p*2.03+vec2(17.1,9.2); a*=.5; } return s; }
float fbm3(vec2 p){ float s=0., a=.5; for(int i=0;i<3;i++){ s+=a*vnoise(p); p=p*2.03+vec2(17.1,9.2); a*=.5; } return s; }
vec2 vor(vec2 p){ vec2 i=floor(p), f=fract(p); float d=8., id=0.;
  for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 g=vec2(x,y); vec2 o=h22(i+g); vec2 r=g+o-f; float dd=dot(r,r);
    if(dd<d){ d=dd; id=h21(i+g); } }
  return vec2(sqrt(d), id); }
`;

const VS_STD = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNrm; layout(location=2) in vec2 aUv;
uniform mat4 uModel, uVP, uLightVP; uniform float uCurl; uniform vec2 uHalf;
out vec3 vW; out vec3 vN; out vec2 vUv; out vec4 vL;
vec3 curl(vec3 p){ vec2 q=p.xy/uHalf; float b=clamp((1.-q.y)*.5,0.,1.);
  return vec3(p.xy, p.z + uCurl*(b*b*.75 + q.x*q.x*b*b*.55 + q.x*q.x*.08)); }
void main(){
  vec3 p=aPos, n=aNrm;
  if(uCurl>0.){ vec3 c=curl(p), cx=curl(p+vec3(.05,0,0)), cy=curl(p+vec3(0,.05,0)); n=normalize(cross(cx-c,cy-c)); p=c; }
  vec4 w=uModel*vec4(p,1.);
  vN=normalize(mat3(uModel)*n); vW=w.xyz; vUv=aUv;
  vL=uLightVP*vec4(w.xyz+vN*.06,1.);
  gl_Position=uVP*w;
}`;

const FS_STD = `#version 300 es
precision highp float;
precision highp sampler2DShadow;
in vec3 vW; in vec3 vN; in vec2 vUv; in vec4 vL;
uniform int uMode; uniform int uRecv; uniform vec3 uColor; uniform float uRough, uMetal, uClear, uEmit, uAlpha;
uniform sampler2D uTex; uniform int uUseTex; uniform vec4 uGloss; uniform vec2 uGrain;
uniform sampler2DShadow uShadow; uniform sampler2D uShadowRaw; uniform float uSTexel; uniform vec2 uLNF;
uniform vec3 uCam, uLPos, uLDir, uLCol; uniform vec2 uSpot;
out vec4 frag;
${GLSL_NOISE}
const float PI=3.14159265;
const vec2 PD[16]=vec2[16](vec2(-.94201,-.39906),vec2(.94558,-.76890),vec2(-.09418,-.92938),vec2(.34495,.29387),
 vec2(-.91588,.45771),vec2(-.81544,-.87912),vec2(-.38277,.27676),vec2(.97484,.75648),vec2(.44323,-.97511),
 vec2(.53742,-.47373),vec2(-.26496,-.41893),vec2(.79197,.19090),vec2(-.24188,.99706),vec2(-.81409,.91437),
 vec2(.19984,.78641),vec2(.14383,-.14100));
vec3 lin(vec3 c){ return pow(c, vec3(2.2)); }
float linZ(float d){ float z=d*2.-1.; return 2.*uLNF.x*uLNF.y/(uLNF.y+uLNF.x-z*(uLNF.y-uLNF.x)); }
// PCSS: engele uzaklığa göre yumuşayan gölge (alıcı düzlem derinlik eğimiyle)
vec3 SP; vec2 SG;
void shadowPrep(){ SP=vL.xyz/vL.w*.5+.5; vec3 dx=dFdx(SP), dy=dFdy(SP); float det=dx.x*dy.y-dx.y*dy.x;
  SG=abs(det)>1e-12 ? vec2(dy.y*dx.z-dx.y*dy.z, dx.x*dy.z-dy.x*dx.z)/det : vec2(0); SG=clamp(SG,vec2(-3.),vec2(3.)); }
float shadowF(){
  vec3 p=SP;
  if(p.z>=1.||p.x<0.||p.y<0.||p.x>1.||p.y>1.) return 1.;
  float bs=0., bn=0.; float sr=uSTexel*16.;
  for(int i=0;i<16;i++){ vec2 o=PD[i]*sr; float d=texture(uShadowRaw,p.xy+o).r; float zb=linZ(d);
    if(zb<linZ(p.z+dot(SG,o))-.05){ bs+=zb; bn+=1.; } }
  if(bn<1.) return 1.;
  float zr=linZ(p.z), zb=bs/bn; float pen=clamp((zr-zb)/zb*110.,1.,24.)*uSTexel;
  float ang=h21(floor(gl_FragCoord.xy*.5))*.0; mat2 R=mat2(.8,.6,-.6,.8);
  float s=0.;
  for(int i=0;i<16;i++){ vec2 o=PD[i]*pen; s+=texture(uShadow,vec3(p.xy+o,p.z+dot(SG,o)-.00015)); }
  for(int i=0;i<16;i++){ vec2 o=R*PD[i]*pen*.55; s+=texture(uShadow,vec3(p.xy+o,p.z+dot(SG,o)-.00015)); }
  return s/32.;
}
float D_GGX(float NH,float a){ float a2=a*a; float d=NH*NH*(a2-1.)+1.; return a2/(PI*d*d); }
float G_S(float NV,float NL,float r){ float k=(r+1.)*(r+1.)/8.; return NV/(NV*(1.-k)+k)*NL/(NL*(1.-k)+k); }
vec3 F_S(float c,vec3 f0){ return f0+(1.-f0)*pow(1.-c,5.); }
mat3 tbn(vec3 N){ vec3 dp1=dFdx(vW), dp2=dFdy(vW); vec2 du1=dFdx(vUv), du2=dFdy(vUv);
  vec3 dp2p=cross(dp2,N), dp1p=cross(N,dp1); vec3 T=dp2p*du1.x+dp1p*du2.x; vec3 B=dp2p*du1.y+dp1p*du2.y;
  float m=inversesqrt(max(dot(T,T),dot(B,B))+1e-12); return mat3(T*m,B*m,N); }
float corkH(vec2 p){ vec2 v=vor(p*2.3); float g=smoothstep(.05,.6,v.x); return .55*(1.-g*.6)+.3*fbm3(p*1.7)+.12*v.y; }
float plH(vec2 p){ return fbm3(p*2.2)*.6+fbm3(p*9.)*.25; }
void main(){
  shadowPrep();
  vec3 N=normalize(vN); if(uMode==5 && !gl_FrontFacing) N=-N;
  vec3 alb=lin(uColor); float rough=uRough, metal=uMetal, clear=uClear, sheen=0., ao=1.;
  vec2 P=vW.xy;
  if(uMode==1){ // mantar pano
    float fw=clamp(length(fwidth(P))*2.2,0.,1.); float det=1.-smoothstep(.15,.9,fw);
    vec2 v=vor(P*2.3); float big=fbm(P*.035); float mid=fbm3(P*.45);
    vec3 c1=vec3(.50,.33,.18), c2=vec3(.64,.45,.27), cg=vec3(.32,.19,.09);
    vec3 c=mix(c1,c2,mix(.5,v.y,det*.8)*.6+mid*.5);
    c=mix(c,cg,smoothstep(.42,.75,v.x)*.45*det);
    c*=.78+.34*big; if(h21(floor(P*9.))>.992) c*=mix(1.,.5,det);
    alb=lin(c); rough=.88;
    float e=.04, h=corkH(P), hx=corkH(P+vec2(e,0)), hy=corkH(P+vec2(0,e));
    N=normalize(vec3(-(hx-h)/e*.12*det,-(hy-h)/e*.12*det,1.)); ao=.8+.2*mix(.6,h,det);
  } else if(uMode==2){ // ahşap çerçeve
    float al=dot(P,uGrain), ac=dot(P,vec2(-uGrain.y,uGrain.x))+vW.z*.6;
    float ring=sin(ac*5.+fbm(vec2(al*.04,ac*.8))*7.); float fl=fbm(vec2(al*.15,ac*3.));
    vec3 c=mix(vec3(.20,.10,.05),vec3(.38,.21,.10),ring*.5+.5); c=mix(c,vec3(.13,.06,.03),fl*.5);
    alb=lin(c); rough=.42; clear=.7;
  } else if(uMode==3){ // sıva duvar
    float h=plH(P); vec3 c=vec3(.16,.19,.19)*(.85+.3*fbm(P*.08));
    alb=lin(c); rough=.92;
    float e=.04, hx=plH(P+vec2(e,0)), hy=plH(P+vec2(0,e)); N=normalize(vec3(-(hx-h)/e*.05,-(hy-h)/e*.05,1.));
  } else if(uMode==4){ // yün ip
    float t=fract(vUv.x*3.2+vUv.y*1.); float rid=smoothstep(0.,.5,abs(t-.5));
    float fz=vnoise(vec2(vUv.x*40.,vUv.y*6.));
    alb=lin(uColor)*(.75+.35*rid)*(.9+.2*fz); rough=.75; sheen=.9;
  } else if(uMode==5){ // kağıt kart / fotoğraf
    vec3 tc=texture(uTex,vUv).rgb; float g=fbm3(vUv*vec2(70.,90.));
    alb=lin(tc)*(.93+.1*g); rough=.78;
    bool gl=all(greaterThan(vUv,uGloss.xy))&&all(lessThan(vUv,uGloss.zw)); if(gl){ rough=.28; clear=.6; }
    mat3 M=tbn(N); float e=.004, h=fbm3(vUv*160.), hx=fbm3((vUv+vec2(e,0))*160.), hy=fbm3((vUv+vec2(0,e))*160.);
    if(!gl) N=normalize(M*vec3(-(hx-h)*1.2,-(hy-h)*1.2,1.));
  } else if(uUseTex==1){ alb=lin(texture(uTex,vUv).rgb); }

  vec3 V=normalize(uCam-vW); vec3 Lv=uLPos-vW; float dist=length(Lv); vec3 L=Lv/dist;
  float NL=max(dot(N,L),0.), NV=max(dot(N,V),1e-3); vec3 H=normalize(L+V); float NH=max(dot(N,H),0.), VH=max(dot(V,H),0.);
  float spot=smoothstep(uSpot.x,uSpot.y,dot(-L,uLDir));
  float sh=(NL>0.&&spot>0.&&uRecv==1)?shadowF():1.;
  vec3 f0=mix(vec3(.04),alb,metal); vec3 F=F_S(VH,f0); float a=max(rough*rough,.002);
  vec3 spec=D_GGX(NH,a)*G_S(NV,NL,rough)*F/max(4.*NV*NL,1e-3);
  vec3 kd=(1.-F)*(1.-metal);
  vec3 col=(kd*alb/PI+spec)*NL;
  if(clear>0.){ float Fc=.04+.96*pow(1.-VH,5.); col=col*(1.-Fc*clear)+vec3(D_GGX(NH,.0025)*G_S(NV,NL,.05)*Fc/max(4.*NV*NL,1e-3)*NL*clear); }
  if(sheen>0.) col+=alb*pow(1.-NV,3.)*sheen*NL*.8;
  col*=uLCol*spot*sh;
  // dolgu ışığı (soğuk, sağdan) + ortam
  vec3 Lf=normalize(vec3(.75,-.25,.6)); float NLf=max(dot(N,Lf),0.);
  col+=alb*NLf*vec3(.08,.11,.16)*.9;
  vec3 amb=mix(vec3(.035,.035,.04),vec3(.06,.065,.08),N.y*.5+.5);
  col+=alb*amb*ao*1.4;
  vec3 R=reflect(-V,N); float env=smoothstep(-.2,.8,R.y);
  col+=F_S(NV,f0)*mix(vec3(.02),vec3(.25,.22,.18),env)*(1.-rough)*(1.-rough)*.5*(1.+clear);
  col+=lin(uColor)*uEmit;
  frag=vec4(col,uAlpha);
}`;

const VS_DEPTH = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
uniform mat4 uModel, uLightVP; uniform float uCurl; uniform vec2 uHalf;
vec3 curl(vec3 p){ vec2 q=p.xy/uHalf; float b=clamp((1.-q.y)*.5,0.,1.);
  return vec3(p.xy, p.z + uCurl*(b*b*.75 + q.x*q.x*b*b*.55 + q.x*q.x*.08)); }
void main(){ vec3 p=aPos; if(uCurl>0.) p=curl(p); gl_Position=uLightVP*uModel*vec4(p,1.); }`;
const FS_DEPTH = `#version 300 es
precision mediump float; out vec4 o; void main(){ o=vec4(1); }`;

// yumuşak temas gölgesi (AO lekesi) — çarpımsal karışım
const VS_AO = `#version 300 es
layout(location=0) in vec3 aPos; layout(location=2) in vec2 aUv;
uniform mat4 uModel, uVP; out vec2 vUv;
void main(){ vUv=aUv; gl_Position=uVP*uModel*vec4(aPos,1.); }`;
const FS_AO = `#version 300 es
precision highp float; in vec2 vUv; uniform vec2 uInner; uniform float uStr; out vec4 o;
void main(){ vec2 q=abs(vUv-.5)*2.; vec2 d=max(q-uInner,0.)/max(1.-uInner,1e-3);
  float a=(1.-smoothstep(0.,1.,length(d)))*uStr; o=vec4(vec3(1.-a),1.); }`;

const VS_FS = `#version 300 es
const vec2 P[3]=vec2[3](vec2(-1,-1),vec2(3,-1),vec2(-1,3)); out vec2 vUv;
void main(){ vec2 p=P[gl_VertexID]; vUv=p*.5+.5; gl_Position=vec4(p,0,1); }`;
const FS_BRIGHT = `#version 300 es
precision highp float; in vec2 vUv; uniform sampler2D uT; out vec4 o;
void main(){ vec3 c=texture(uT,vUv).rgb; float l=max(c.r,max(c.g,c.b)); o=vec4(c*max(l-1.1,0.)/max(l,1e-3),1); }`;
const FS_BLUR = `#version 300 es
precision highp float; in vec2 vUv; uniform sampler2D uT; uniform vec2 uDir; out vec4 o;
void main(){ const float W[5]=float[5](.227027,.1945946,.1216216,.054054,.016216);
  vec3 c=texture(uT,vUv).rgb*W[0]; for(int i=1;i<5;i++){ c+=texture(uT,vUv+uDir*float(i)*1.4).rgb*W[i]; c+=texture(uT,vUv-uDir*float(i)*1.4).rgb*W[i]; }
  o=vec4(c,1); }`;
const FS_FINAL = `#version 300 es
precision highp float; in vec2 vUv; uniform sampler2D uScene, uBloom1, uBloom2; uniform vec2 uRes; uniform float uSeed, uExpo; out vec4 o;
${GLSL_NOISE}
vec3 aces(vec3 x){ const float a=2.51,b=.03,c=2.43,d=.59,e=.14; return clamp((x*(a*x+b))/(x*(c*x+d)+e),0.,1.); }
void main(){
  vec2 cv=vUv-.5; float r2=dot(cv,cv);
  vec2 off=cv*r2*.006;
  vec3 c=vec3(texture(uScene,vUv+off).r, texture(uScene,vUv).g, texture(uScene,vUv-off).b);
  c+=texture(uBloom1,vUv).rgb*.4+texture(uBloom2,vUv).rgb*.35;
  c*=uExpo;
  c=aces(c);
  float asp=uRes.x/uRes.y; float vg=smoothstep(1.15,.25,length(cv*vec2(asp*.8,1.)*1.25)); c*=mix(.22,1.,vg);
  c=pow(c,vec3(1./2.2));
  c+=(h21(vUv*uRes+uSeed)-.5)*.028;
  o=vec4(c,1);
}`;

// ------------------------------- Renderer ----------------------------------
class Renderer {
  constructor(canvas) {
    this.cv = canvas;
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: true, preserveDrawingBuffer: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WebGL2 yok');
    this.gl = gl;
    this.hdr = !!gl.getExtension('EXT_color_buffer_float');
    gl.getExtension('OES_texture_float_linear');
    this.aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    this.P = {
      std: this.prog(VS_STD, FS_STD), depth: this.prog(VS_DEPTH, FS_DEPTH), ao: this.prog(VS_AO, FS_AO),
      bright: this.prog(VS_FS, FS_BRIGHT), blur: this.prog(VS_FS, FS_BLUR), fin: this.prog(VS_FS, FS_FINAL),
    };
    this.emptyVao = gl.createVertexArray();
    this.SH = 2048;
    this.initShadow();
    this.white = this.texFromPixels(new Uint8Array([255, 255, 255, 255]), 1, 1);
    this.w = this.h = 0;
  }
  prog(vs, fs) {
    const gl = this.gl;
    const mk = (t, s) => { const sh = gl.createShader(t); gl.shaderSource(sh, s); gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh) + '\n' + s.split('\n').map((l, i) => (i + 1) + ': ' + l).join('\n'));
      return sh; };
    const p = gl.createProgram(); gl.attachShader(p, mk(gl.VERTEX_SHADER, vs)); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const cache = {}; p.u = n => (n in cache ? cache[n] : (cache[n] = gl.getUniformLocation(p, n)));
    return p;
  }
  mesh(g, dynamic = false) {
    const gl = this.gl, m = { vao: gl.createVertexArray(), bufs: [], count: g.idx.length, dynamic };
    gl.bindVertexArray(m.vao);
    [[g.pos, 3], [g.nrm, 3], [g.uv, 2]].forEach(([d, n], i) => {
      const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(d), dynamic ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
      gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, 0, 0); m.bufs.push(b);
    });
    m.ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m.ib);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(g.idx), dynamic ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return m;
  }
  updateMesh(m, g) {
    const gl = this.gl;
    [g.pos, g.nrm, g.uv].forEach((d, i) => { gl.bindBuffer(gl.ARRAY_BUFFER, m.bufs[i]); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(d), gl.DYNAMIC_DRAW); });
    gl.bindVertexArray(m.vao); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m.ib);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(g.idx), gl.DYNAMIC_DRAW); gl.bindVertexArray(null);
    m.count = g.idx.length;
  }
  freeMesh(m) { const gl = this.gl; m.bufs.forEach(b => gl.deleteBuffer(b)); gl.deleteBuffer(m.ib); gl.deleteVertexArray(m.vao); }
  texFromPixels(px, w, h) {
    const gl = this.gl, t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, px); return t;
  }
  texFromCanvas(c, old) {
    const gl = this.gl, t = old || gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (this.aniso) gl.texParameterf(gl.TEXTURE_2D, this.aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(this.aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
    return t;
  }
  initShadow() {
    const gl = this.gl, S = this.SH;
    this.shTex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.shTex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, S, S);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.smpCmp = gl.createSampler();
    gl.samplerParameteri(this.smpCmp, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.samplerParameteri(this.smpCmp, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
    gl.samplerParameteri(this.smpCmp, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.samplerParameteri(this.smpCmp, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.samplerParameteri(this.smpCmp, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.samplerParameteri(this.smpCmp, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.smpRaw = gl.createSampler();
    gl.samplerParameteri(this.smpRaw, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.samplerParameteri(this.smpRaw, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.samplerParameteri(this.smpRaw, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.samplerParameteri(this.smpRaw, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.shFbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, this.shFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.shTex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  colorTex(w, h) {
    const gl = this.gl, t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, 1, this.hdr ? gl.RGBA16F : gl.RGBA8, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    return { t, f, w, h };
  }
  resize(w, h) {
    if (w === this.w && h === this.h) return;
    const gl = this.gl; this.w = w; this.h = h;
    for (const x of this.targets || []) { gl.deleteTexture(x.t); gl.deleteFramebuffer(x.f); }
    if (this.ms) { gl.deleteFramebuffer(this.ms.f); gl.deleteRenderbuffer(this.ms.c); gl.deleteRenderbuffer(this.ms.d); }
    const samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES));
    const c = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, c);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, this.hdr ? gl.RGBA16F : gl.RGBA8, w, h);
    const d = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, d);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.DEPTH_COMPONENT24, w, h);
    const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, c);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, d);
    this.ms = { f, c, d };
    this.scene = this.colorTex(w, h);
    const h2 = [Math.max(1, w >> 1), Math.max(1, h >> 1)], h4 = [Math.max(1, w >> 2), Math.max(1, h >> 2)], h8 = [Math.max(1, w >> 3), Math.max(1, h >> 3)];
    this.b2a = this.colorTex(...h2); this.b4a = this.colorTex(...h4); this.b4b = this.colorTex(...h4);
    this.b8a = this.colorTex(...h8); this.b8b = this.colorTex(...h8);
    this.targets = [this.scene, this.b2a, this.b4a, this.b4b, this.b8a, this.b8b];
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  pass(p, target, setup) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.f : null);
    gl.viewport(0, 0, target ? target.w : this.w, target ? target.h : this.h);
    gl.useProgram(p); setup && setup(p);
    gl.bindVertexArray(this.emptyVao); gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  bindTex(unit, t, p, name) { const gl = this.gl; gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(p.u(name), unit); }

  // sahne: { cam:{eye,target,fov,near,far}, light:{pos,target,fov}, items:[{mesh, model, mat, shadow, curl, half}], aos:[{model, inner, str}], aoMesh }
  render(sc) {
    const gl = this.gl, W = this.w, H = this.h;
    const proj = M4.persp(sc.cam.fov, W / H, sc.cam.near, sc.cam.far);
    const view = M4.lookAt(sc.cam.eye, sc.cam.target, [0, 1, 0]);
    const VP = M4.mul(proj, view); this.VP = VP; this.invVP = M4.invert(VP);
    const L = sc.light, ln = L.near, lf = L.far;
    const lVP = M4.mul(M4.persp(L.fov, 1, ln, lf), M4.lookAt(L.pos, L.target, [0, 1, 0]));
    let ldx = L.target[0] - L.pos[0], ldy = L.target[1] - L.pos[1], ldz = L.target[2] - L.pos[2]; const ll = Math.hypot(ldx, ldy, ldz);

    // 1) gölge haritası
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shFbo); gl.viewport(0, 0, this.SH, this.SH);
    gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.clear(gl.DEPTH_BUFFER_BIT); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
    gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.5, 3.0);
    const pd = this.P.depth; gl.useProgram(pd); gl.uniformMatrix4fv(pd.u('uLightVP'), false, lVP);
    for (const it of sc.items) {
      if (!it.shadow) continue;
      gl.uniformMatrix4fv(pd.u('uModel'), false, it.model); gl.uniform1f(pd.u('uCurl'), it.curl || 0); gl.uniform2fv(pd.u('uHalf'), it.half || [1, 1]);
      gl.bindVertexArray(it.mesh.vao); gl.drawElements(gl.TRIANGLES, it.mesh.count, gl.UNSIGNED_SHORT, 0);
    }
    gl.disable(gl.POLYGON_OFFSET_FILL);

    // 2) ana geçiş (MSAA, HDR)
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.ms.f); gl.viewport(0, 0, W, H);
    gl.clearColor(0.01, 0.012, 0.014, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const ps = this.P.std; gl.useProgram(ps);
    gl.uniformMatrix4fv(ps.u('uVP'), false, VP); gl.uniformMatrix4fv(ps.u('uLightVP'), false, lVP);
    gl.uniform3fv(ps.u('uCam'), sc.cam.eye); gl.uniform3fv(ps.u('uLPos'), L.pos);
    gl.uniform3f(ps.u('uLDir'), ldx / ll, ldy / ll, ldz / ll); gl.uniform3fv(ps.u('uLCol'), L.color);
    gl.uniform2f(ps.u('uSpot'), Math.cos(L.cone), Math.cos(L.cone * 0.15)); gl.uniform2f(ps.u('uLNF'), ln, lf);
    gl.uniform1f(ps.u('uSTexel'), 1 / this.SH);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.shTex); gl.bindSampler(1, this.smpCmp); gl.uniform1i(ps.u('uShadow'), 1);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.shTex); gl.bindSampler(2, this.smpRaw); gl.uniform1i(ps.u('uShadowRaw'), 2);
    gl.uniform1i(ps.u('uTex'), 0);
    const drawItem = it => {
      const m = it.mat;
      gl.uniformMatrix4fv(ps.u('uModel'), false, it.model);
      gl.uniform1i(ps.u('uMode'), m.mode || 0); gl.uniform3fv(ps.u('uColor'), m.color || [1, 1, 1]);
      gl.uniform1f(ps.u('uRough'), m.rough ?? .5); gl.uniform1f(ps.u('uMetal'), m.metal || 0); gl.uniform1f(ps.u('uClear'), m.clear || 0);
      gl.uniform1f(ps.u('uEmit'), m.emit || 0); gl.uniform1i(ps.u('uRecv'), m.noRecv ? 0 : 1); gl.uniform1f(ps.u('uAlpha'), 1);
      gl.uniform2fv(ps.u('uGrain'), m.grain || [1, 0]); gl.uniform4fv(ps.u('uGloss'), m.gloss || [2, 2, 2, 2]);
      gl.uniform1f(ps.u('uCurl'), it.curl || 0); gl.uniform2fv(ps.u('uHalf'), it.half || [1, 1]);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, m.tex || this.white); gl.uniform1i(ps.u('uUseTex'), m.tex ? 1 : 0);
      gl.bindVertexArray(it.mesh.vao); gl.drawElements(gl.TRIANGLES, it.mesh.count, gl.UNSIGNED_SHORT, 0);
    };
    for (const it of sc.items) if (it.layer === 0) drawItem(it);
    // temas gölgeleri
    const pa = this.P.ao; gl.useProgram(pa); gl.uniformMatrix4fv(pa.u('uVP'), false, VP);
    gl.enable(gl.BLEND); gl.blendFunc(gl.DST_COLOR, gl.ZERO); gl.depthMask(false);
    gl.bindVertexArray(sc.aoMesh.vao);
    for (const a of sc.aos) {
      gl.uniformMatrix4fv(pa.u('uModel'), false, a.model); gl.uniform2fv(pa.u('uInner'), a.inner); gl.uniform1f(pa.u('uStr'), a.str);
      gl.drawElements(gl.TRIANGLES, sc.aoMesh.count, gl.UNSIGNED_SHORT, 0);
    }
    gl.disable(gl.BLEND); gl.depthMask(true);
    gl.useProgram(ps);
    for (const it of sc.items) if (it.layer !== 0) drawItem(it);
    gl.bindSampler(1, null); gl.bindSampler(2, null);

    // 3) çöz + bloom + son
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.ms.f); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.scene.f);
    gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.disable(gl.DEPTH_TEST);
    this.pass(this.P.bright, this.b2a, p => this.bindTex(0, this.scene.t, p, 'uT'));
    const blur = (src, dst, dx, dy) => this.pass(this.P.blur, dst, p => { this.bindTex(0, src.t, p, 'uT'); gl.uniform2f(p.u('uDir'), dx / src.w, dy / src.h); });
    blur(this.b2a, this.b4a, 1, 0); blur(this.b4a, this.b4b, 0, 1); blur(this.b4b, this.b4a, 1, 0); blur(this.b4a, this.b4b, 0, 1);
    blur(this.b4b, this.b8a, 1, 0); blur(this.b8a, this.b8b, 0, 1); blur(this.b8b, this.b8a, 2, 0); blur(this.b8a, this.b8b, 0, 2);
    this.pass(this.P.fin, null, p => {
      this.bindTex(0, this.scene.t, p, 'uScene'); this.bindTex(1, this.b4b.t, p, 'uBloom1'); this.bindTex(2, this.b8b.t, p, 'uBloom2');
      gl.uniform2f(p.u('uRes'), W, H); gl.uniform1f(p.u('uSeed'), sc.seed || 0); gl.uniform1f(p.u('uExpo'), sc.exposure || 1);
    });
    gl.enable(gl.DEPTH_TEST);
  }
}
