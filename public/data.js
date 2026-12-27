'use strict';
// Words, colours and the demo shelf. Edit the jokes here.
const STATUS={unread:'Unread',reading:'Currently reading',paused:'Paused',dnf:'Did not finish',finished:'Finished'};
const FORMAT={physical:'Physical',digital:'Digital',audiobook:'Audiobook'};
const METHOD={wheel:'Spin the wheel',blind_date:'Blind date',redeem:'Redemption'};
const REASONS=["I'm not in the mood.","I've already started this one.","I genuinely don't remember owning this.","I have a legitimate reason.","I simply refuse to elaborate."];
const VOTES={justified:'Justified',unjustified:'Unjustified',dramatic:"You're being dramatic"};
const COLORS=[['#e23b3b','#fff','#ffc93c'],['#0f4c81','#fff','#ff8fa3'],['#ffb627','#2d0a21','#e2456b'],['#7a1f5c','#fff','#ff9dc0'],['#f4e8d8','#2d0a21','#e2553b'],['#12708a','#fff','#ffd91f'],['#ff7a59','#2d0a21','#ffe3b0'],['#2b2350','#fff','#8fd3ff'],['#ffb3cd','#2d0a21','#a3195f'],['#3a2417','#fff','#f2a65a']];
const GREET={
 full:["Welcome back. Your unread books held a meeting. You were the agenda.","Buying books and reading books are separate hobbies. Today we try the second one.","Your shelf heard you walk past the bookstore. It would like a word.","Good news: every book here is already paid for.","Another day, another chance to open a book you swore you needed urgently.","The books have been very patient. Suspiciously patient.","You could browse for new books. Or you could be brave."],
 gentle:["Welcome back. Something good is already on your shelf.","Your books are happy to wait, and happy to be picked.","A few pages counts. It always counts.","Let's find you something nice to read."]};
const NEGLECT={
 full:["At this point, the author has probably moved on.","Your bookshelf has officially filed a missing persons report.","It has seen things. Mostly the back of another book.","It has started introducing itself to guests as decor.","It still believes you when you say “next weekend.”","Archaeologists have expressed interest."],
 gentle:["Still here whenever you're ready.","Maybe this is its month.","Good books keep."]};
const VERDICTS={
 unjustified:["The court finds the defendant guilty of excessive book avoidance.","Your appeal has been denied. Please proceed to Chapter One.","The court recognizes your argument but finds your bookshelf unconvinced.","You are hereby sentenced to 30 minutes of uninterrupted reading."],
 dramatic:["The court finds the defendant guilty of theatrics in the first degree.","The jury has asked the defendant to come down off the fainting couch and read.","Let the record show that a sigh is not a legal argument."],
 justified:["The court rules for the reader. The book has been informed and is taking it well.","Rejection upheld. The defendant may leave with dignity and a different book.","Not guilty. The bookshelf will be paying its own legal fees."],
 hung:["The jury is hopelessly divided. The book remains on the shelf, smirking.","A tie. The court has adjourned for snacks."],
 noshow:["Case dismissed. The jury never showed up, presumably because they were reading."]};
const TEASE={
 full:["Will you accept this mysterious literary arrangement?","It has been waiting. It has dressed up.","It says it's a great listener. It is a book.","No small talk. Straight to page one."],
 gentle:["Would you like to meet it?"]};
const PAL={a:'Priya',b:'Marcus',c:'June'};
function demoData(now){
 const D=864e5,day=n=>{const d=new Date(now-n*D);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')},ts=n=>now-n*D;
 const B=[
 ['Dracula','Bram Stoker','physical','Horror','Gothic',420,0,'dark,tense','good and evil,obsession','unread',1247],
 ['Middlemarch','George Eliot','physical','Classic','Literary fiction',850,0,'reflective,slow-burn','marriage,ambition','unread',2310],
 ['The Moonstone','Wilkie Collins','digital','Mystery','Detective',530,0,'mysterious','theft,secrets','unread',640],
 ['Jane Eyre','Charlotte Brontë','physical','Romance','Gothic',530,0,'emotional,dark','independence,secrets','reading',400],
 ['Frankenstein','Mary Shelley','audiobook','Science fiction','Gothic',0,510,'dark,reflective','creation,isolation','unread',310],
 ['The Count of Monte Cristo','Alexandre Dumas','physical','Adventure','Historical',1240,0,'adventurous,tense','betrayal,revenge','dnf',1800],
 ['A Room with a View','E. M. Forster','digital','Romance','Comedy of manners',240,0,'light,funny','travel,convention','unread',95],
 ['Twenty Thousand Leagues Under the Seas','Jules Verne','audiobook','Science fiction','Adventure',0,960,'adventurous','the sea,exploration','unread',720],
 ['Emma','Jane Austen','physical','Romance','Comedy of manners',470,0,'funny,light','matchmaking,class','finished',900],
 ['The Turn of the Screw','Henry James','digital','Horror','Ghost story',140,0,'tense,mysterious','haunting,doubt','unread',210],
 ['Moby-Dick','Herman Melville','physical','Adventure','Literary fiction',650,0,'dark,slow-burn','obsession,the sea','paused',1500],
 ['The Woman in White','Wilkie Collins','audiobook','Mystery','Gothic',0,1500,'mysterious,tense','identity,secrets','unread',null],
 ['Anne of Green Gables','L. M. Montgomery','digital','Classic','Coming of age',320,0,'light,emotional','belonging,friendship','unread',160,'Anne of Green Gables',1],
 ['The Hound of the Baskervilles','Arthur Conan Doyle','physical','Mystery','Detective',250,0,'mysterious,tense','family legend,the supernatural','unread',830,'Sherlock Holmes',null],
 ['The Time Machine','H. G. Wells','digital','Science fiction','Time travel',120,0,'adventurous,reflective','time,class','finished',500],
 ['Little Women','Louisa May Alcott','physical','Classic','Coming of age',500,0,'emotional,light','sisterhood,ambition','unread',1010]];
 const s={books:{},own:{},sel:{},cases:{},sessions:{},settings:{main:{joined:true,joined_at:ts(90),share_default:true}},club:{},ballots:{}};
 B.forEach((r,i)=>{const id='d'+i;s.books[id]={id,title:r[0],author:r[1],format:r[2],genre:r[3],subgenre:r[4],pages:r[5]||null,minutes:r[6]||null,moods:r[7].split(','),themes:r[8].split(','),status:r[9],series:r[11]||'',series_no:r[12]||null,confirmed:true,added_date:null,times_abandoned:r[9]=='dnf'?2:0,last_activity:null,created_at:now};
  if(r[10]!=null)s.own[id]={id,book_id:id,user_id:'me',date_acquired:day(r[10]),ownership_date_confidence:i%3?'exact':'approximate'}});
 Object.assign(s.books.d3,{current_page:212,started:day(9),last_activity:day(0)});s.books.d10.last_activity=day(410);s.books.d5.last_activity=day(700);s.books.d8.finished=day(40);s.books.d14.finished=day(12);
 [0,1,2,3,5,6,9].forEach(n=>s.sessions['s'+n]={id:'s'+n,book_id:'d3',date:day(n),minutes:20+n*4,created_at:ts(n)});
 const sel=(id,b,m,n,acc,st,reason,x)=>s.sel[id]={id,user_id:'me',book_id:b,title:s.books[b].title,author:s.books[b].author,format:s.books[b].format,selection_method:m,selection_date:ts(n),accepted:acc,status:st,rejection_reason:reason||null,group_visible:true,session_id:id,reroll_no:0,pool_size:11,filters:[],...x};
 sel('h1','d3','wheel',9,true,'accepted',null,{began_at:ts(9)});sel('h2','d1','wheel',26,false,'rerolled');sel('h3','d0','wheel',26,false,'tribunal',REASONS[4],{session_id:'h2',reroll_no:1});sel('h4','d14','blind_date',30,true,'accepted',null,{began_at:ts(25),completed_at:ts(12)});sel('h5','d1','redeem',60,false,'bypassed',REASONS[3]);
 s.cases.c1={id:'c1',user_id:'me',book_id:'d0',selection_history_id:'h3',case_status:'open',verdict:null,created_at:ts(1),reason:REASONS[4],plea:'It was looking at me.',before_group:true};
 const row=(id,t,a,f,m,n,x)=>({id,title:t,author:a,format:f,selection_method:m,selection_date:ts(n),accepted:null,status:'pending',...x});
 s.club={a:{joined_at:ts(80),days:[day(0),day(1),day(2)],selections:[row('pa','Persuasion','Jane Austen','physical','blind_date',.2,{accepted:true,status:'accepted',began_at:ts(.1)})],cases:[]},
  b:{joined_at:ts(70),days:[day(4)],selections:[row('pb','War and Peace','Leo Tolstoy','physical','wheel',.6,{accepted:false,status:'tribunal',rejection_reason:REASONS[0]})],cases:[{id:'cb',user_id:'b',selection_history_id:'pb',title:'War and Peace',author:'Leo Tolstoy',format:'physical',reason:REASONS[0],plea:'It is structurally load-bearing. The shelf needs it.',case_status:'open',verdict:null,created_at:ts(.6)}]},
  c:{joined_at:ts(60),days:[day(0)],selections:[row('pc','The Secret Garden','Frances Hodgson Burnett','audiobook','redeem',3,{accepted:true,status:'accepted',began_at:ts(3),completed_at:ts(1)})],cases:[]}};
 s.ballots={a:{votes:{c1:{id:'a_c1',tribunal_case_id:'c1',voter_id:'a',vote:'dramatic',comment:'Books do not have eyes.',created_at:ts(.8)}},witnessed:{h1:ts(8),h3:ts(20)},comments:{}},b:{votes:{},witnessed:{h1:ts(8)},comments:{}},c:{votes:{cb:{id:'c_cb',tribunal_case_id:'cb',voter_id:'c',vote:'justified',comment:'I have seen that shelf. The defendant has a point.',created_at:ts(.3)}},witnessed:{},comments:{}}};
 return s}
