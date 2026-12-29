const segments = 120;
const crossSections = 8;
const rowSize = crossSections + 1;
const radians = Math.PI / 180;
const drawingSize = 1340;
const spineRadius = 462;
const innerRadius = 300;
const outerRadius = 635;

function createProgram(gl) {
  const sources = [
    [gl.VERTEX_SHADER, `
      attribute vec2 position;
      attribute vec2 uv;
      varying vec2 artworkUV;
      void main() {
        artworkUV = uv;
        gl_Position = vec4(position, 0.0, 1.0);
      }
    `],
    [gl.FRAGMENT_SHADER, `
      precision mediump float;
      uniform sampler2D artwork;
      varying vec2 artworkUV;
      void main() {
        gl_FragColor = texture2D(artwork, artworkUV);
      }
    `],
  ];
  const program = gl.createProgram();
  for (const [type, source] of sources) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(shader));
    }
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(program));
  }
  return program;
}

function createMesh(image) {
  const vertices = new Float32Array((segments + 1) * rowSize * 4);
  const triangles = [];
  for (let row = 0; row <= segments; row++) {
    for (let col = 0; col < rowSize; col++) {
      const radius = innerRadius + (outerRadius - innerRadius) * col / crossSections;
      // The cut between the snout and the tail is slightly diagonal.
      const cut = 217.5 - 3.8 * Math.max(0, Math.min(1, (radius - 450) / 26));
      const angle = (cut + 360 * row / segments) * radians;
      const index = row * rowSize + col;
      vertices[index * 4 + 2] = (625 + radius * Math.cos(angle)) / image.width;
      vertices[index * 4 + 3] = (620 + radius * Math.sin(angle)) / image.height;
      if (row < segments && col < crossSections) {
        triangles.push(index, index + 1, index + rowSize,
          index + 1, index + rowSize + 1, index + rowSize);
      }
    }
  }
  return {vertices, indices: new Uint16Array(triangles)};
}

function poseSpine(spine, seconds) {
  for (let row = 0; row <= segments; row++) {
    const t = row / segments;
    // Leave more room for the head. The rest of the body spans a shorter arc.
    const arc = 270 * t + 90 * t * (1 - t) ** 3;
    const angle = (197 + arc - seconds * 18) * radians;
    // The bend travels from head to tail, with more swing toward the tip.
    const swing = 5 + 31 * t;
    const radius = spineRadius + swing * Math.sin(8.8 * t - seconds * 2.05);
    spine[row * 2] = radius * Math.cos(angle);
    spine[row * 2 + 1] = radius * Math.sin(angle);
  }
}

function skinMesh(vertices, spine) {
  for (let row = 0; row <= segments; row++) {
    const previous = Math.max(0, row - 1) * 2;
    const next = Math.min(segments, row + 1) * 2;
    const dx = spine[next] - spine[previous];
    const dy = spine[next + 1] - spine[previous + 1];
    const length = Math.hypot(dx, dy);
    const x = spine[row * 2];
    const y = spine[row * 2 + 1];
    // Keep the head's proportions and ease into a slimmer body and tail.
    const body = Math.max(0, Math.min(1, (row / segments - 0.08) / 0.2));
    const thickness = 1 - 0.24 * body * body * (3 - 2 * body);
    for (let col = 0; col < rowSize; col++) {
      const offset = (innerRadius - spineRadius + (outerRadius - innerRadius) * col / crossSections) * thickness;
      const index = (row * rowSize + col) * 4;
      vertices[index] = (x + dy / length * offset) * 2 / drawingSize;
      vertices[index + 1] = -(y - dx / length * offset) * 2 / drawingSize;
    }
  }
}

export async function mountDragon(hero) {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl', {alpha: true, antialias: true});
  if (!gl) return;

  const image = new Image();
  image.src = new URL('../general-images/rynkar-dragon-orbit.png', import.meta.url);
  await image.decode();

  const program = createProgram(gl);
  const {vertices, indices} = createMesh(image);
  const spine = new Float32Array((segments + 1) * 2);
  gl.useProgram(program);
  const vertexBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, vertices.byteLength, gl.DYNAMIC_DRAW);
  const indexBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
  for (const [attribute, offset] of [['position', 0], ['uv', 8]]) {
    const location = gl.getAttribLocation(program, attribute);
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, 2, gl.FLOAT, false, 16, offset);
  }
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
  gl.uniform1i(gl.getUniformLocation(program, 'artwork'), 0);

  canvas.className = 'dragon-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  hero.append(canvas);

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let visible = false;
  let frame = 0;
  let lastTime = 0;
  let seconds = 0;

  function draw() {
    poseSpine(spine, seconds);
    skinMesh(vertices, spine);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, vertices);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawElements(gl.TRIANGLES, indices.length, gl.UNSIGNED_SHORT, 0);
  }

  function tick(now) {
    const elapsed = now - lastTime;
    if (!lastTime || elapsed >= 1000 / 30) {
      if (lastTime) seconds += Math.min(elapsed, 100) / 1000;
      lastTime = now;
      draw();
    }
    frame = requestAnimationFrame(tick);
  }

  function updatePlayback() {
    const play = visible && !document.hidden && !reducedMotion.matches;
    if (play && !frame) {
      frame = requestAnimationFrame(tick);
    } else if (!play && frame) {
      cancelAnimationFrame(frame);
      frame = 0;
      lastTime = 0;
    }
  }

  const resize = new ResizeObserver(([entry]) => {
    const size = Math.max(1, Math.round(entry.contentRect.width * Math.min(devicePixelRatio, 2)));
    canvas.width = size;
    canvas.height = size;
    gl.viewport(0, 0, size, size);
    draw();
  });
  resize.observe(canvas);
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    updatePlayback();
  }).observe(hero);
  reducedMotion.addEventListener('change', updatePlayback);
  document.addEventListener('visibilitychange', updatePlayback);
}
