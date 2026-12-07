import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', args: ['--autoplay-policy=no-user-gesture-required'] });
const p = await b.newPage();
await p.goto('http://127.0.0.1:8899/tools/video.html');
await new Promise(r => setTimeout(r, 2500));
console.log(await p.evaluate(() => {
  const v = document.querySelector('video');
  return { w: v.videoWidth, h: v.videoHeight, dur: v.duration, rs: v.readyState, err: v.error && v.error.message };
}));
await b.close();
