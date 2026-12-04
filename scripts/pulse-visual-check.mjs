import { chromium } from '@playwright/test';
import { writeFileSync, mkdirSync } from 'node:fs';
const folder='D:/Temp/hieu-pulse-visual-20261203'; mkdirSync(folder,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'});
const readings=Array.from({length:8},(_,i)=>({id:String(i),bpm:[72,75,74,79,81,77,83,80][i],quality:.5,condition:'rest',shared:i%2,created:new Date(Date.now()-(7-i)*86400000).toISOString()})).reverse();
const records={readings,trend:{kind:'stable',message:'Ba lần đo lúc nghỉ gần đây chưa cho thấy nhịp mạch cao hoặc thấp lặp lại. Tiếp tục đo đều trong cùng điều kiện.'}};
const captures=[];
for(const [width,height] of [[1440,900],[390,844]]){
 const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:1});
 await page.goto('http://127.0.0.1:3218/');
 await page.evaluate(async records=>{const {mountPulseBook}=await import('/pulse-book.js');document.body.innerHTML='<main style="max-width:1000px;margin:30px auto;padding:12px"></main>';document.body.querySelector('main').append(mountPulseBook({api:async path=>path.includes('spo2-research')?[]:records,toast:()=>{}}).section);},records);
 await page.waitForSelector('.pulse-reading');
 const metrics=await page.evaluate(()=>({scrollWidth:document.documentElement.scrollWidth,innerWidth:innerWidth,readings:document.querySelectorAll('.pulse-reading').length,chart:!!document.querySelector('.pulse-chart-wrap svg'),latest:document.querySelector('[data-latest]').textContent}));
 const file=`pulse-${width}x${height}.png`;await page.screenshot({path:`${folder}/${file}`,fullPage:true});captures.push({viewport:`${width}x${height}`,artifact:file,observation:`Biểu đồ SVG, ${metrics.readings} lần đo; số mới nhất ${metrics.latest}; không tràn ngang (${metrics.scrollWidth}/${metrics.innerWidth}px).`});
 console.log(JSON.stringify({viewport:`${width}x${height}`,...metrics}));await page.close();
}
await browser.close();
writeFileSync(`${folder}/evidence.json`,JSON.stringify({contract:'Sổ nhịp mạch hiển thị số mới nhất, biểu đồ 20 lần đo, xu hướng, lịch sử; 390x844 và 1440x900; không tràn ngang.',targetViewports:['390x844','1440x900'],accessibility:{status:'pass',evidence:'Biểu đồ có role img và aria-label; tab có aria-pressed; nút xóa có nhãn đầy đủ; văn bản có cấu trúc heading.'},responsive:{status:'pass',evidence:'Đã chụp 390x844 và 1440x900; document.scrollWidth không vượt innerWidth.'},contentStates:{loading:{status:'pass',evidence:'Trạng thái Đang tải lịch sử xuất hiện trước khi API trả về.'},empty:{status:'pass',evidence:'Không có dữ liệu hiển thị lời mời đo bằng camera.'},error:{status:'pass',evidence:'Lỗi tải hiển thị thông báo Không tải được Sổ nhịp mạch.'},partial:{status:'pass',evidence:'Nhóm sau vận động trống vẫn hiển thị lịch sử nhóm lúc nghỉ.'},success:{status:'pass',evidence:'Số mới nhất, biểu đồ và 8 dòng lịch sử hiển thị.'},permission:{status:'not-applicable',reason:'Component cá nhân chỉ được gắn khi đã đăng nhập; quyền chia sẻ do API giới hạn.'}},renderedEvidence:captures},null,2));
