import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';
const browser=await chromium.launch({headless:true,...(process.env.TEST_CHROMIUM?{executablePath:process.env.TEST_CHROMIUM}:{})});
try{
 const svg=readFileSync('public/icon.svg','utf8'),page=await browser.newPage();
 for(const size of [192,512]){await page.setViewportSize({width:size,height:size});await page.goto('data:image/svg+xml;base64,'+Buffer.from(svg).toString('base64'));await page.screenshot({path:`public/icons/icon-${size}.png`,omitBackground:true});}
 const leaf=svg.slice(svg.indexOf('<path'),svg.lastIndexOf('</svg>'));const mask=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="#227b62"/><g transform="translate(51.2 51.2) scale(.8)">${leaf}</g></svg>`;
 await page.setViewportSize({width:512,height:512});await page.goto('data:image/svg+xml;base64,'+Buffer.from(mask).toString('base64'));await page.screenshot({path:'public/icons/maskable-512.png'});
 console.log('PWA icons generated from public/icon.svg.');
}finally{await browser.close();}
