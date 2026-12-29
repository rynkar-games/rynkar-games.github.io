/* Shared, build-free renderer. All editable copy lives in content.json. */
(() => {
 'use strict';
 const app = document.getElementById('app');
 const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const safeUrl = value => {
  if (typeof value !== 'string' || !value.trim()) return '';
  const raw = value.trim();
  if (/^(?:assets\/|\.\/assets\/)/.test(raw) && !raw.includes('..')) return escape(raw);
  try { const url = new URL(raw); return ['https:', 'http:', 'mailto:'].includes(url.protocol) ? escape(url.href) : ''; } catch { return ''; }
 };
 const icons = {play:'<path d="m9 5 11 7-11 7Z"/>',menu:'<path d="M4 7h16M4 12h16M4 17h16"/>',close:'<path d="m6 6 12 12M6 18 18 6"/>',left:'<path d="m15 5-7 7 7 7"/>',right:'<path d="m9 5 7 7-7 7"/>',mail:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 6 9 7 9-7"/>',googlePlay:'<path d="m5 3 15 9-15 9Z"/><path d="m5 3 10 14M5 21 15 7"/>',youtube:'<rect x="2" y="5" width="20" height="14" rx="4"/><path d="m10 9 5 3-5 3Z"/>',instagram:'<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><path d="M17 7h.01"/>',spark:'<path d="m12 2 2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5Z"/>',apple:'<path d="M16 3c-2 0-3 2-3 3 2 0 3-2 3-3ZM12 8c-5-3-8 1-7 5 1 5 3 8 6 6 1-.5 2-.5 3 0 3 2 5-2 6-5-4-1-4-4-1-6-2-2-4-1-7 0Z"/>'};
 const icon = name => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${icons[name] || icons.spark}</svg>`;
 const external = (url, label, klass='', symbol='') => safeUrl(url) ? `<a class="${klass}" href="${safeUrl(url)}" target="_blank" rel="noopener noreferrer">${symbol ? icon(symbol) : ''}${escape(label)}</a>` : '';
 const gameHref = game => ['money-empire','traction-rush'].includes(game.slug) ? `${escape(game.slug)}.html` : `game.html?game=${encodeURIComponent(game.slug)}`;
 const termsHref = game => `${escape(game.slug)}-terms.html`;
 const privacyHref = game => {
  const url=game.links?.privacyPolicy;
  return typeof url==='string'&&/^[a-z0-9]+(?:-[a-z0-9]+)*\.html$/.test(url)?escape(url):safeUrl(url);
 };
 let imageAssets={};
 const image = (src, alt, klass='', eager=false, sizes='(max-width: 700px) 100vw, 50vw') => {
  if(!safeUrl(src))return '';
  const asset=src===data.siteSettings.logoImage?undefined:imageAssets[src];
  const loading=eager?'fetchpriority="high" loading="eager"':'loading="lazy"';
  if(!asset||!safeUrl(asset.src))return `<img src="${safeUrl(src)}" alt="${escape(alt)}" class="${klass}" ${loading} decoding="async">`;
  const preview=/^data:image\/webp;base64,[A-Za-z0-9+/=]+$/.test(asset.preview)?asset.preview:'';
  const width=Math.max(1,Number(asset.width)||1),height=Math.max(1,Number(asset.height)||1);
  const sources=(asset.variants||[]).filter(v=>safeUrl(v.src)&&Number(v.width)>0).map(v=>`${safeUrl(v.src)} ${Number(v.width)}w`).join(', ');
  return `<span class="media-shell" data-progressive style="aspect-ratio:${width}/${height};${preview?`--image-preview:url('${preview}')`:''}"><img src="${safeUrl(asset.src)}" ${sources?`srcset="${sources}" sizes="${escape(sizes)}"`:''} width="${width}" height="${height}" alt="${escape(alt)}" class="${klass}" data-fallback="${safeUrl(asset.source||src)}" ${loading} decoding="async"></span>`;
 };
 function revealImages(scope=app){
  scope.querySelectorAll('[data-progressive]').forEach(shell=>{
   const img=shell.querySelector('img');let fallbackUsed=false;
   const reveal=()=>{const ready=img.decode?img.decode():Promise.resolve();ready.catch(()=>{}).then(()=>{if(img.naturalWidth>0)shell.classList.add('is-loaded')})};
   img.addEventListener('load',reveal);
   img.addEventListener('error',()=>{if(!fallbackUsed&&img.dataset.fallback){fallbackUsed=true;img.removeAttribute('srcset');img.src=img.dataset.fallback}else shell.classList.add('is-failed')});
   if(img.complete&&img.naturalWidth>0)reveal();
  });
 }
 const titleMarkup = value => {
  const template = document.createElement('template'); template.innerHTML = value || '';
  function sanitize(node) { return [...node.childNodes].map(child => child.nodeType === Node.TEXT_NODE ? escape(child.textContent) : child.nodeType !== Node.ELEMENT_NODE ? '' : child.tagName === 'BR' ? '<br>' : child.tagName === 'SPAN' ? `<span class="text-gradient">${sanitize(child)}</span>` : sanitize(child)).join(''); }
  return sanitize(template.content);
 };
 function videoId(value) {
  if (/^[\w-]{11}$/.test(value || '')) return value;
  try { const u = new URL(value); if (!['www.youtube.com','youtube.com','youtu.be','www.youtu.be','m.youtube.com'].includes(u.hostname)) return ''; const id = u.hostname.endsWith('youtu.be') ? u.pathname.split('/')[1] : u.searchParams.get('v') || u.pathname.split('/').filter(Boolean).at(-1); return /^[\w-]{11}$/.test(id) ? id : ''; } catch { return ''; }
 }
 function gameVideos(game) {
  const links=Array.isArray(game.youtubeVideos)?game.youtubeVideos:[game.youtubeId];
  const seen=new Set();
  return links.filter(value=>typeof value==='string').map(value=>({id:videoId(value),url:value,portrait:/\/shorts\//i.test(value)})).filter(video=>video.id&&!seen.has(video.id)&&seen.add(video.id));
 }
 function trailerSection(game,videos) {
  if(!videos.length&&!safeUrl(game.video))return '';
  const media=videos.length ? `<div class="trailer-grid">${videos.map((video,index)=>`<article class="trailer-card"><div class="trailer-frame${video.portrait?' portrait':''}">${image(video.portrait?(game.screenshots[index]||game.image):game.image,'')}<button class="play-trailer" data-inline-video="${video.id}" aria-label="Play ${escape(game.title)} video ${index+1}"><span class="play-circle">${icon('play')}</span>Watch video${videos.length>1?` · ${index+1}`:''}</button></div><div class="video-caption"><span>Video${videos.length>1?` ${index+1}`:''}</span>${external(`https://www.youtube.com/watch?v=${video.id}`,'Watch on YouTube','text-link','youtube')}</div></article>`).join('')}</div>` : `<video class="trailer-frame" controls preload="none" poster="${safeUrl(game.image)}" src="${safeUrl(game.video)}"></video>`;
  return `<section class="section trailer"><div class="wrap"><div class="section-head"><div><div class="eyebrow">See it in motion</div><h2>Press play.</h2></div></div>${media}</div></section>`;
 }
 let data, shots=[], shotIndex=0;
 const copy = (key, fallback='') => escape(data.copy?.[key] ?? fallback);
 const brand = () => `<a href="index.html" class="brand" aria-label="${escape(data.siteSettings.logo)} home">${image(data.siteSettings.logoImage, '', '', true, '56px')}<span class="wordmark">${escape(data.siteSettings.logo.replace(/\s+games$/i,''))}<small>GAMES</small></span></a>`;
 function header() { return `<a class="skip" href="#main">Skip to content</a><header class="header"><nav class="nav wrap" aria-label="Main navigation">${brand()}<button class="menu-toggle" aria-expanded="false" aria-controls="nav-links">${icon('menu')} Menu</button><div class="nav-links" id="nav-links"><a href="index.html#games">The games</a><a href="index.html#about">The studio</a>${external(data.siteSettings.socialLinks.googlePlay,'Google Play')}<a href="index.html#contact" class="nav-contact">Get in touch</a></div></nav></header>`; }
 function footer() { return `<footer class="footer"><div class="wrap"><div class="footer-top">${brand()}<p class="footer-tag">${copy('footerText')}</p><div class="footer-links"><a href="index.html#games">Games</a><a href="index.html#about">Studio</a><a href="index.html#contact">Contact</a></div></div><div class="footer-bottom"><span>© ${new Date().getFullYear()} ${escape(data.siteSettings.logo)}. All rights reserved.</span><div class="footer-legal">${data.games.filter(g=>g.terms).map(g=>`<a href="${termsHref(g)}">${escape(g.title)} · Terms</a>${privacyHref(g)?`<a href="${privacyHref(g)}">${escape(g.title)} · Privacy Policy</a>`:''}`).join('')}<a href="app-ads.txt">app-ads.txt</a></div></div></div></footer>`; }
 function storeButtons(game) { return external(game.links.googlePlay,'Google Play','button gold','googlePlay') + external(game.links.appStore,'App Store','button','apple'); }
 function card(game) { return `<article class="game-card"><a href="${gameHref(game)}" class="game-art" aria-label="Discover ${escape(game.title)}">${image(game.image,game.title)}</a><div class="game-info"><span class="game-category">${escape(game.category)}</span><h3><a href="${gameHref(game)}">${escape(game.title)}</a></h3><p>${escape(game.description)}</p><div class="actions"><a href="${gameHref(game)}" class="text-link">Discover the game</a>${external(game.links.googlePlay,'Get it on Google Play','text-link','googlePlay')}</div></div></article>`; }
 function home() {
  const paragraphs = data.hero.description.split(/\n\s*\n/); const story = paragraphs.slice(1).join('\n\n');
  return `<main id="main"><section class="hero" id="home"><div class="wrap hero-grid"><div><div class="eyebrow">${copy('heroEyebrow')}</div><h1>${titleMarkup(data.hero.title)}</h1><p class="hero-lead">${copy('heroLead',paragraphs[0])}</p><div class="actions"><a class="button gold" href="#games">Explore our games</a><a class="button" href="#about">Meet the studio</a></div></div><div class="hero-art">${image(data.siteSettings.logoImage,data.siteSettings.logo,'',true)}<span class="art-note">Curiosity · Craft · A little chaos</span></div></div><div class="wrap hero-bottom"><span>${icon('spark')} Independently imagined. Made for your downtime.</span><a href="#games">Find your next escape</a><span>Rynkar Games / Independent studio</span></div></section><section class="section wrap" id="games"><div class="section-head"><div><div class="eyebrow">${copy('gamesEyebrow')}</div><h2>${copy('gamesTitle')}</h2></div><p>${copy('gamesDescription')}</p></div><div class="game-grid">${data.games.map(card).join('')}</div></section><section class="section studio" id="about"><div class="wrap studio-grid"><div><div class="eyebrow">${copy('studioEyebrow')}</div><h2>${escape(data.about.title)}</h2><p class="studio-intro">${escape(data.about.description)}</p><div class="studio-stamp">${escape(data.siteSettings.logo)}</div></div><div class="studio-story"><h3>${copy('storyTitle')}</h3><p style="margin-top:24px">${escape(paragraphs[1] || paragraphs[0])}</p>${story ? `<details><summary>A little more about us</summary><p>${escape(paragraphs.slice(2).join('\n\n'))}</p></details>` : ''}</div></div></section><section class="contact" id="contact"><div class="wrap contact-grid"><div><div class="eyebrow">${copy('contactEyebrow')}</div><h2>${copy('contactTitle')}</h2></div><div><p class="contact-copy">${copy('contactDescription')}</p><a class="contact-email" href="mailto:${escape(data.siteSettings.contactEmail)}">${escape(data.siteSettings.contactEmail)}</a><div class="socials">${external(data.siteSettings.socialLinks.instagram,'Instagram','','instagram')}${external(data.siteSettings.socialLinks.youtube,'YouTube','','youtube')}${external(data.siteSettings.socialLinks.googlePlay,'Google Play','','googlePlay')}</div></div></div></section></main>`;
 }
 function detail(game) {
  const videos=gameVideos(game),id=videos[0]?.id; shots=game.screenshots;
  return `<main id="main"><div class="wrap"><nav class="breadcrumbs" aria-label="Breadcrumb"><a href="index.html">Home</a><span>/</span><a href="index.html#games">Games</a><span>/</span><span>${escape(game.title)}</span></nav><section class="detail-hero"><div><div class="eyebrow">${escape(game.category)}</div><h1>${escape(game.title)}</h1><p class="detail-description">${escape(game.description)}</p><div class="actions">${storeButtons(game)}${id ? `<button class="button" data-video="${id}" data-portrait="${videos[0].portrait}">${icon('play')} Watch trailer</button>` : ''}</div><dl class="detail-meta"><div><dt>Developer</dt><dd>${escape(data.siteSettings.logo)}</dd></div>${game.releaseDate ? `<div><dt>Release</dt><dd>${escape(game.releaseDate)}</dd></div>` : ''}</dl>${game.terms ? `<div class="detail-legal"><a href="${termsHref(game)}" class="text-link">Terms of Service</a>${privacyHref(game)?`<a href="${privacyHref(game)}" class="text-link">Privacy Policy</a>`:''}</div>` : ''}</div><div class="detail-visual">${image(game.image,game.title,'detail-cover',true)}</div></section></div>${shots.length ? `<section class="section wrap"><div class="section-head"><div><div class="eyebrow">A closer look</div><h2>Inside the game.</h2></div><p>Get a feel for the world before you jump in.</p></div><div class="gallery">${shots.map((src,i)=>`<button class="shot" data-shot="${i}" aria-label="Enlarge ${escape(game.title)} screenshot ${i+1}">${image(src,`${game.title} — screenshot ${i+1}`,'',false,'(max-width: 700px) 64vw, 25vw')}</button>`).join('')}</div></section>` : ''}${trailerSection(game,videos)}<section class="section wrap"><div class="section-head"><div><div class="eyebrow">Keep exploring</div><h2>More from the studio.</h2></div><a href="index.html#games" class="text-link">All games</a></div><div class="game-grid">${data.games.filter(g=>g.slug!==game.slug).map(card).join('')}</div></section></main>`;
 }
 function terms(game) {
  const terms=game.terms; if(!terms) throw Error('This game has no terms document.');
  const replace = text => escape(String(text ?? '').replaceAll('{{gameTitle}}',game.title).replaceAll('{{studioName}}',data.siteSettings.logo).replaceAll('{{contactEmail}}',data.siteSettings.contactEmail));
  return `<main class="wrap" id="main"><nav class="breadcrumbs" aria-label="Breadcrumb"><a href="index.html">Home</a><span>/</span><a href="${gameHref(game)}">${escape(game.title)}</a><span>/</span><span>Legal</span></nav><header class="legal-heading"><div class="eyebrow">Legal information</div><h1>${escape(terms.title)}</h1><p>${escape(game.title)}</p><div class="legal-meta"><span>Last updated: <time datetime="${escape(terms.updated)}">${escape(terms.updated)}</time></span><a href="${gameHref(game)}">Back to the game</a>${privacyHref(game)?`<a href="${privacyHref(game)}">Privacy Policy</a>`:''}</div></header><div class="legal-layout"><aside class="legal-toc"><p>In this document</p><nav aria-label="Document sections">${terms.sections.map((s,i)=>`<a href="#section-${i}">${escape(s.title)}</a>`).join('')}</nav></aside><article><p class="legal-intro">${replace(terms.intro)}</p>${terms.sections.map((s,i)=>`<section class="legal-section" id="section-${i}"><h2>${escape(s.title)}</h2>${s.paragraphs.map(p=>`<p>${replace(p)}</p>`).join('')}${s.items?.length ? `<ul>${s.items.map(item=>`<li>${replace(item)}</li>`).join('')}</ul>` : ''}</section>`).join('')}<div class="legal-contact"><p>${escape(data.siteSettings.logo)}</p><a href="mailto:${escape(data.siteSettings.contactEmail)}">${escape(data.siteSettings.contactEmail)}</a></div></article></div></main>`;
 }
 function dialogs() {return `<dialog id="lightbox" aria-label="Screenshot gallery"><div class="dialog-head"><span id="shot-count"></span><button class="icon-button" data-close aria-label="Close gallery">${icon('close')}</button></div><div class="lightbox-stage"><button class="icon-button" id="shot-prev" aria-label="Previous screenshot">${icon('left')}</button><img id="shot-image" alt=""><button class="icon-button" id="shot-next" aria-label="Next screenshot">${icon('right')}</button></div></dialog><dialog id="video-dialog" class="video-dialog" aria-label="Game trailer"><div class="dialog-head"><span>Official trailer</span><button class="icon-button" data-close aria-label="Close trailer">${icon('close')}</button></div><div class="video-stage"></div></dialog>`;}
 function showShot(index){
  shotIndex=(index+shots.length)%shots.length;
  const img=document.getElementById('shot-image'),source=shots[shotIndex],asset=imageAssets[source];
  const selected=String(shotIndex);img.dataset.selected=selected;img.classList.add('is-loading');
  img.style.backgroundImage=asset?.preview&&/^data:image\/webp;base64,[A-Za-z0-9+/=]+$/.test(asset.preview)?`url('${asset.preview}')`:'';
  img.onload=()=>{const ready=img.decode?img.decode():Promise.resolve();ready.catch(()=>{}).then(()=>{if(img.dataset.selected===selected)img.classList.remove('is-loading')})};
  img.onerror=()=>img.classList.remove('is-loading');
  if(asset){img.width=asset.width;img.height=asset.height}
  img.src=safeUrl(asset?.src||source).replaceAll('&amp;','&');img.alt=`Screenshot ${shotIndex+1} of ${shots.length}`;
  document.getElementById('shot-count').textContent=`${shotIndex+1} / ${shots.length}`;
 }
 function iframe(id){return `<iframe src="https://www.youtube-nocookie.com/embed/${id}?autoplay=1" title="Official game trailer" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`;}
 function events(){
  revealImages();
  const menu=document.querySelector('.menu-toggle'), links=document.querySelector('.nav-links');
  menu.onclick=()=>{const open=menu.getAttribute('aria-expanded')!=='true';menu.setAttribute('aria-expanded',String(open));links.classList.toggle('open',open)};
  links.onclick=e=>{if(e.target.closest('a')){menu.setAttribute('aria-expanded','false');links.classList.remove('open')}};
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&links.classList.contains('open')){links.classList.remove('open');menu.setAttribute('aria-expanded','false');menu.focus()}});
  document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>b.closest('dialog').close());
  document.querySelectorAll('dialog').forEach(d=>d.addEventListener('click',e=>{if(e.target===d){const r=d.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)d.close()}}));
  const box=document.getElementById('lightbox');document.querySelectorAll('[data-shot]').forEach(b=>b.onclick=()=>{showShot(Number(b.dataset.shot));box.showModal()});
  document.getElementById('shot-prev').onclick=()=>showShot(shotIndex-1);document.getElementById('shot-next').onclick=()=>showShot(shotIndex+1);
  box.addEventListener('keydown',e=>{if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();showShot(shotIndex+(e.key==='ArrowRight'?1:-1))}});
  let touchX;box.addEventListener('touchstart',e=>{touchX=e.changedTouches[0].clientX},{passive:true});box.addEventListener('touchend',e=>{const delta=e.changedTouches[0].clientX-touchX;if(Math.abs(delta)>50)showShot(shotIndex+(delta<0?1:-1))},{passive:true});
  const video=document.getElementById('video-dialog');video.addEventListener('close',()=>video.querySelector('.video-stage').replaceChildren());
  document.querySelectorAll('[data-video]').forEach(b=>b.onclick=()=>{video.classList.toggle('portrait',b.dataset.portrait==='true');video.querySelector('.video-stage').innerHTML=iframe(b.dataset.video);video.showModal()});
  document.querySelectorAll('[data-inline-video]').forEach(b=>b.onclick=()=>{b.parentElement.innerHTML=iframe(b.dataset.inlineVideo)});
 }
 function metadata(game,page){
  const title=page==='terms'?`${game.terms.title} | ${game.title}`:game?`${game.title} | ${data.siteSettings.logo}`:data.siteSettings.logo;
  const description=page==='terms'?`${game.terms.title} for ${game.title}.`:game?.description||data.siteSettings.description;
  document.title=title;
  for(const [selector,content] of [['meta[name="description"]',description],['meta[property="og:title"]',title],['meta[property="og:description"]',description],['meta[property="og:image"]',new URL(game?.image||data.siteSettings.logoImage,location.href).href]]) {const meta=document.querySelector(selector);if(meta)meta.content=content;}
 }
 function dragonMotion(){
  if(window.matchMedia('(prefers-reduced-motion: reduce)').matches)return '';
  return `<svg class="dragon-motion-defs" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false"><defs><filter id="dragon-undulate" x="-12%" y="-12%" width="124%" height="124%" color-interpolation-filters="sRGB"><feTurbulence type="fractalNoise" baseFrequency="0.008 0.014" numOctaves="1" seed="8" result="ripple"><animate attributeName="baseFrequency" values="0.008 0.014;0.014 0.008;0.008 0.014" dur="7s" repeatCount="indefinite"/></feTurbulence><feDisplacementMap in="SourceGraphic" in2="ripple" scale="16" xChannelSelector="R" yChannelSelector="G"><animate attributeName="scale" values="12;24;12" dur="5s" repeatCount="indefinite"/></feDisplacementMap></filter></defs></svg>`;
 }
 async function init(){try{
  const [response,manifest]=await Promise.all([fetch('content.json',{cache:'no-cache'}),fetch('assets/optimized/manifest.json',{cache:'no-cache'}).then(r=>r.ok?r.json():{}).catch(()=>({}))]);
  if(!response.ok)throw Error('Content could not be loaded.'); data=await response.json();imageAssets=manifest.images||{};
  const page=document.body.dataset.page||'home',slug=document.body.dataset.game||new URLSearchParams(location.search).get('game');
  const game=page==='home'?null:data.games.find(g=>g.slug===slug);if(page!=='home'&&!game)throw Error('Game not found.');
  if(/^#[\da-f]{6}$/i.test(data.siteSettings.primaryColor))document.documentElement.style.setProperty('--gold',data.siteSettings.primaryColor);
  if(/^#[\da-f]{6}$/i.test(data.siteSettings.secondaryColor))document.documentElement.style.setProperty('--light-gold',data.siteSettings.secondaryColor);
  metadata(game,page); app.innerHTML=header()+(page==='terms'?terms(game):page==='game'?detail(game):home())+footer()+dialogs()+(page==='home'?dragonMotion():'');events();
  if(location.hash)requestAnimationFrame(()=>document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView());
 }catch(error){if(!app.hasAttribute('data-static-content'))app.innerHTML=`<main class="wrap load-message" id="main"><div class="eyebrow">Rynkar Games</div><h1>Something didn’t load.</h1><p>${escape(error.message)}</p><p>Try refreshing the page, or <a href="index.html">return home</a>.</p></main>`;console.error(error);}}
 init();
})();
