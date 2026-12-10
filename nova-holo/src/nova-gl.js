// NOVA 家园 WebGL 光效层
// 一张全屏画布，用 mix-blend-mode: screen 叠在场景上：只"加光"，不遮挡插画。
// 所有光源位置由 nova-home.js 每帧按相机投影后传进来，所以缩放、平移、穿窗时光会跟着走。

const VERT = `attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}`;

const FRAG = `
precision mediump float;
uniform vec2 uRes;      // 画布 CSS 像素尺寸
uniform float uScale;   // 每 CSS 像素对应的画布像素
uniform float uTime;
uniform float uRoomW, uGardenW, uFlash;
uniform vec3 uWin;      // 窗户中心 xy，半宽
uniform vec4 uPatch;    // 地板窗影中心 xy，半径 xy
uniform vec3 uLamp;     // 灯罩中心 xy，半径
uniform vec4 uLampPool; // 灯下光斑
uniform float uDust;    // 灰尘格子尺寸
uniform vec3 uMoon;
uniform vec3 uSun;
uniform float uHorizon;
uniform vec4 uPond;
uniform vec3 uLan0, uLan1, uLan2;
uniform float uFly;     // 萤火虫格子尺寸

float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}

float ell(vec2 p, vec2 c, vec2 r){return length((p-c)/r);}

// 程序化粒子：每个格子一颗，缓慢漂移；返回亮度
float motes(vec2 p, float cell, float t, float size, float blinkSpeed){
  vec2 g = floor(p/cell);
  float acc = 0.;
  for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++){
    vec2 id = g+vec2(float(i),float(j));
    float h = h21(id);
    float h2 = h21(id+17.3);
    vec2 drift = vec2(sin(t*0.37+h*31.)*0.35, cos(t*0.29+h2*23.)*0.35);
    vec2 c = (id + 0.5 + drift*0.8 + (vec2(h,h2)-0.5)*0.5)*cell;
    float d = length(p-c);
    float blink = 0.35+0.65*pow(0.5+0.5*sin(t*blinkSpeed+h*40.),2.);
    acc += (exp(-d*d/(size*size)) + 0.18*exp(-d/(size*5.)))*blink*step(0.45,h2);
  }
  return acc;
}

void main(){
  vec2 p = vec2(gl_FragCoord.x, uRes.y*uScale - gl_FragCoord.y)/uScale;
  float t = uTime;
  vec3 col = vec3(0.);

  if(uRoomW > 0.001){
    vec3 room = vec3(0.);
    // 窗户本身的辉光
    float wg = exp(-pow(ell(p, uWin.xy, vec2(uWin.z, uWin.z*1.15)),2.)*1.4);
    room += vec3(1.,.72,.6)*wg*.22;

    // 光柱：从窗户斜向前下方散开
    vec2 d = p - (uWin.xy - vec2(0., uWin.z*0.4));
    float ang = atan(d.x + uWin.z*0.25, d.y);
    float cone = smoothstep(.62, .18, abs(ang)) * smoothstep(-uWin.z*.2, uWin.z*.9, d.y);
    float fall = exp(-length(d)/(uWin.z*4.2));
    float stripes = .55 + .45*sin(ang*23. + t*.35)*sin(ang*41. - t*.22 + 1.7);
    float mull = mix(.45, 1., smoothstep(.015, .06, abs(ang + .04)));
    float rays = cone*fall*stripes*mull;
    room += vec3(1.,.74,.56)*rays*.42;

    // 地板上的窗影（带十字窗棂的影子）
    float pe = ell(p, uPatch.xy, uPatch.zw);
    float patchL = smoothstep(1., .35, pe);
    float sx = smoothstep(.012, .03, abs(p.x-uPatch.x)/uPatch.z);
    float sy = smoothstep(.02, .06, abs(p.y-uPatch.y+uPatch.w*.15)/uPatch.w);
    room += vec3(1.,.78,.6)*patchL*sx*sy*.24;

    // 落地灯：呼吸般轻微闪烁
    float flick = .9 + .06*sin(t*6.3)*sin(t*2.7) + .04*sin(t*11.);
    float ld = length(p-uLamp.xy)/uLamp.z;
    room += vec3(1.,.8,.52)*(exp(-ld*ld*.9)*.55 + exp(-ld*.55)*.12)*flick;
    float pool = smoothstep(1., .2, ell(p, uLampPool.xy, uLampPool.zw));
    room += vec3(1.,.78,.5)*pool*.16*flick;

    // 光里的浮尘：只在被照亮的地方看得到
    float lit = clamp(rays*2.2 + exp(-ld*.8)*.8 + wg*.6, 0., 1.);
    room += vec3(1.,.9,.75)*motes(p + vec2(0., t*6.), uDust, t, 1.6, 1.3)*lit*1.25;

    // 穿窗时的暖光闪白
    room += vec3(1.,.86,.72)*uFlash*(.12 + .33*wg);
    room *= 1. - uFlash*.45;
    col += room*uRoomW;
  }

  if(uGardenW > 0.001){
    vec3 g = vec3(0.);
    // 落日余晖与地平线薄雾
    float sd = length(p-uSun.xy)/uSun.z;
    g += vec3(1.,.66,.5)*exp(-sd*sd*1.2)*.22;
    g += vec3(1.,.6,.55)*exp(-pow((p.y-uHorizon)/(uRes.y*.1),2.))*.12;

    // 月光：光晕 + 一道细长的横向星芒
    vec2 md = p-uMoon.xy;
    float mr = length(md)/uMoon.z;
    g += vec3(.92,.9,1.)*(exp(-mr*.75)*.28 + exp(-mr*mr*.5)*.18);
    g += vec3(.9,.9,1.)*exp(-abs(md.y)/(uMoon.z*.05))*exp(-abs(md.x)/(uMoon.z*5.))*.22;

    // 灯笼
    float lp = .85 + .15*sin(t*2.1);
    for(int i=0;i<3;i++){
      vec3 L = i==0 ? uLan0 : (i==1 ? uLan1 : uLan2);
      float ldd = length(p-L.xy)/L.z;
      g += vec3(1.,.78,.45)*(exp(-ldd*ldd*1.5)*.5 + exp(-ldd*.7)*.12)*lp;
    }

    // 池塘闪光
    float pe = ell(p, uPond.xy, uPond.zw);
    if(pe < 1.){
      vec2 gp = p/vec2(7.,4.);
      float h = h21(floor(gp));
      float tw = pow(.5+.5*sin(t*2.6+h*60.), 18.);
      float dd = length(fract(gp)-.5);
      g += vec3(1.,.9,.95)*tw*step(.7,h)*smoothstep(.35,0.,dd)*(1.-pe)*1.2;
    }

    // 萤火虫：只在地平线以下
    float below = smoothstep(uHorizon - uRes.y*.25, uHorizon + uRes.y*.05, p.y);
    g += vec3(1.,.93,.55)*motes(p + vec2(sin(t*.2)*20., 0.), uFly, t*.8, 2.4, 1.9)*below*.85;

    col += g*uGardenW;
  }

  gl_FragColor = vec4(col, 1.);
}`;

export function createGlow(canvas) {
  const gl = canvas.getContext('webgl', { premultipliedAlpha: false, antialias: false, alpha: false });
  if (!gl) return null;
  const sh = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  };
  let prog;
  try {
    prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  } catch (e) {
    console.warn('NOVA 光效不可用：', e);
    return null;
  }
  gl.useProgram(prog);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'a');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

  const U = {};
  const u = (name) => (U[name] ??= gl.getUniformLocation(prog, name));
  const t0 = performance.now();
  let scale = 1;

  function resize() {
    // 光效很柔和，不需要满分辨率：最高 1 倍像素，省电
    scale = Math.min(1, window.devicePixelRatio || 1);
    canvas.width = Math.round(innerWidth * scale);
    canvas.height = Math.round(innerHeight * scale);
    gl.viewport(0, 0, canvas.width, canvas.height);
  }
  resize();
  addEventListener('resize', resize);

  return {
    draw(s) {
      gl.uniform2f(u('uRes'), innerWidth, innerHeight);
      gl.uniform1f(u('uScale'), scale);
      gl.uniform1f(u('uTime'), s.frozen ? 12 : (performance.now() - t0) / 1000);
      gl.uniform1f(u('uRoomW'), s.roomW);
      gl.uniform1f(u('uGardenW'), s.gardenW);
      gl.uniform1f(u('uFlash'), s.flash);
      gl.uniform3fv(u('uWin'), s.win);
      gl.uniform4fv(u('uPatch'), s.patch);
      gl.uniform3fv(u('uLamp'), s.lamp);
      gl.uniform4fv(u('uLampPool'), s.lampPool);
      gl.uniform1f(u('uDust'), s.dust);
      gl.uniform3fv(u('uMoon'), s.moon);
      gl.uniform3fv(u('uSun'), s.sun);
      gl.uniform1f(u('uHorizon'), s.horizon);
      gl.uniform4fv(u('uPond'), s.pond);
      gl.uniform3fv(u('uLan0'), s.lan[0]);
      gl.uniform3fv(u('uLan1'), s.lan[1]);
      gl.uniform3fv(u('uLan2'), s.lan[2]);
      gl.uniform1f(u('uFly'), s.fly);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
  };
}
