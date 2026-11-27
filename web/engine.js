// Движок правил «Оборота» v1.2 (+ рыночные события и сделки с подтверждением) — без интерфейса и ботов.
// Работает в браузере ведущего (телевизор) и в Node (тесты). Источник — прототип proto/app.html.
// Всё состояние партии — один JSON-объект S: его можно сохранить, передать и загрузить обратно.
(function (root) {
"use strict";
const ENT = __ENT__;
const ENT_POS = [1,3,6,8,9,11,13,14,16,18,19,21,23,24,26,27,29,31,32,34,37,39];
// ставки за кредитный жетон (свод v1.4): 15 · 15 · 20 · 30 — кредит окупается только при умном вложении
const PHASES = {'Подъём':{m:1.5,r:15,b:1.25},'Стабильность':{m:1,r:15,b:1},'Спад':{m:.75,r:20,b:1},'Кризис':{m:.5,r:30,b:.75}};
const ECO = [
{ph:'Подъём',n:'Стройбум',rev:{'Стройка':2}},
{ph:'Подъём',n:'Потребительский спрос',rev:{'Торговля':2,'Пищепром':2}},
{ph:'Подъём',n:'Цифровизация',rev:{'Технологии':2}},
{ph:'Стабильность',n:'Ровный год',rev:{}},
{ph:'Стабильность',n:'Госпрограмма села',rev:{'Агро':2}},
{ph:'Стабильность',n:'Экспорт леса',rev:{'Лес':2}},
{ph:'Стабильность',n:'Импортозамещение',rev:{'Металл':2}},
{ph:'Спад',n:'Охлаждение рынка жилья',rev:{'Стройка':0}},
{ph:'Спад',n:'Дешёвая нефть',rev:{'Энергохимия':.5}},
{ph:'Спад',n:'Сокращение расходов',rev:{'Торговля':.5,'Агро':2}},
{ph:'Кризис',n:'Банковский кризис',rev:{},half:1},
{ph:'Кризис',n:'Кризис неплатежей',rev:{'Технологии':0},util:2}];
const NEWS = [
{id:'goszakaz',n:'Госзаказ',t:0,d:'+60 за каждое ваше предприятие в Стройке и Металле'},
{id:'export',n:'Экспортный контракт',t:0,d:'+40 за каждое ваше предприятие в Агро и Лесе'},
{id:'investor',n:'Инвестор',t:0,d:'+200 сейчас, в следующем отчётном периоде верните 250'},
{id:'rival',n:'Банкротство конкурента',t:0,d:'Купите любое свободное предприятие за 70% цены'},
{id:'sanitary',n:'Санитарная проверка',t:0,d:'−30 за каждое ваше предприятие в Пищепроме и Торговле'},
{id:'eco',n:'Экологический надзор',t:0,d:'−40 за каждое в Энергохимии и Металле; если таких нет, +20'},
{id:'staff',n:'Кадровый голод',t:0,d:'В вашем следующем отчётном периоде содержание ×2'},
{id:'carriers',n:'Тарифы перевозчиков',t:0,d:'Заплатите по 20 каждому владельцу логистического центра'},
{id:'softloan',n:'Льготный кредит',t:1,d:'До 2 кредитов по фиксированной ставке 5 сверх лимита'},
{id:'subsidy',n:'Субсидия на модернизацию',t:1,d:'Постройте один уровень за половину стоимости'},
{id:'fastbuild',n:'Ускоренная стройка',t:1,d:'Поднимите одно предприятие на 2 уровня за ход'},
{id:'marketing',n:'Маркетинговая кампания',t:1,d:'До вашего отчётного периода плата клиента на одном предприятии ×2'},
// t:2 — рыночное событие: срабатывает для всех, как только открывается в ленте, и сразу уходит в сброс
{id:'privat',n:'Приватизация',t:2,d:'Банк выставляет на аукцион свободное предприятие по выбору игрока, открывшего карту; старт — 30% цены'},
{id:'rateUp',n:'Повышение ключевой ставки',t:2,d:'До смены фазы ставка по плавающим кредитам +5'},
{id:'rateDown',n:'Снижение ключевой ставки',t:2,d:'До смены фазы ставка по плавающим кредитам −5 (не ниже 5)'},
{id:'taxHoliday',n:'Налоговые каникулы',t:2,d:'До смены фазы налоги на прибыль и на имущество не взимаются'},
{id:'utilIndex',n:'Индексация тарифов ЖКХ',t:2,d:'До смены фазы плата клиентов на Энергосети и Водоканале ×2'}];
// колода новостей: 12 видов личных карт по 2 копии + рыночные события (приватизация — 2 копии, остальные по 1) = 30
const NEWS_DECK=(()=>{const d=[];NEWS.forEach((c,i)=>{const k=c.t<2?2:(c.id==='privat'?2:1);for(let j=0;j<k;j++)d.push(i)});return d})();
// ---- поле ----
const CELLS = new Array(40);
CELLS[0]={t:'start',n:'Отчётный период'};CELLS[10]={t:'audit',n:'Аудит'};CELLS[20]={t:'bank',n:'Банк'};CELLS[30]={t:'goaudit',n:'Налоговая проверка'};
[2,17,22,33].forEach(i=>CELLS[i]={t:'news',n:'Новости'});
[7,36].forEach(i=>CELLS[i]={t:'biz',n:'Деловой центр'});
CELLS[4]={t:'taxI',n:'Налог на прибыль'};CELLS[38]={t:'taxP',n:'Налог на имущество'};
[[5,'Ж/д терминал'],[15,'Речной порт'],[25,'Автобаза'],[35,'Аэропорт-карго']].forEach(([i,n])=>CELLS[i]={t:'log',n,price:200,mort:100});
[[12,'Энергосеть'],[28,'Водоканал']].forEach(([i,n])=>CELLS[i]={t:'util',n,price:150,mort:75});
ENT_POS.forEach((p,k)=>CELLS[p]=Object.assign({t:'ent'},ENT[k],{n:ENT[k].name}));
CELLS.forEach((c,i)=>c.pos=i);
const PROPS = CELLS.filter(c=>['ent','log','util'].includes(c.t)).map(c=>c.pos);
const LOGS=[5,15,25,35], UTILS=[12,28];
const GROUPS = {}; ENT_POS.forEach(p=>{(GROUPS[CELLS[p].group]=GROUPS[CELLS[p].group]||[]).push(p)});
const GOLD = 18;                       // золотых жетонов холдинга в коробке
// Кредиты v1.2: долг больше 60% лимита — плавающие жетоны в отчётный период на 5 дороже
const PREMIUM_AT = 0.6, PREMIUM = 5;
const c10 = x=>Math.ceil(x/10-1e-9)*10;
const fmt = n=>String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g,' ');

let S = null;
// Случайность только через состояние: одна и та же партия воспроизводится, а «Отменить» на ведущем
// возвращает и колоды. Генератор mulberry32, зерно хранится в S.rs.
function rnd(n){let t=(S.rs=(S.rs+0x6D2B79F5)>>>0);t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);
 return Math.floor((((t^(t>>>14))>>>0)/4294967296)*n)}
function shuffle(a){for(let i=a.length-1;i>0;i--){const j=rnd(i+1);[a[i],a[j]]=[a[j],a[i]]}return a}

// журнал: n — сквозной номер записи, по нему телефоны получают только новые строки
function L(t){S.logN=(S.logN||0)+1;S.log.unshift({r:S.round,t,n:S.logN});if(S.log.length>150)S.log.pop()}
const P=i=>S.players[i];
const act=()=>S.players[S.active];
const alive=()=>S.players.filter(p=>!p.bankrupt);
const eco=()=>ECO[S.eco.now];
const CYCLE=['Подъём','Стабильность','Спад','Кризис'];
const nextPhase=ph=>CYCLE[(CYCLE.indexOf(ph)+1)%4];
// карта фазы: своя перемешанная стопка у каждой фазы, без повторов, пока стопка не кончится
function ecoDraw(ph){const D=S.eco.decks;if(!D[ph]||!D[ph].length)D[ph]=shuffle(ECO.map((e,i)=>i).filter(i=>ECO[i].ph===ph&&i!==S.eco.now));return D[ph].shift()}
const ph=()=>PHASES[eco().ph];
// ---- расчёты ----
const owns=(pid,g)=>GROUPS[g].every(p=>S.props[p].owner===pid);
const nOwn=(pid,list)=>list.filter(p=>S.props[p].owner===pid).length;
const levels=pid=>ENT_POS.reduce((a,p)=>a+(S.props[p].owner===pid?S.props[p].level:0),0);
const entCnt=pid=>ENT_POS.filter(p=>S.props[p].owner===pid).length;
const buildCost=pos=>c10(CELLS[pos].up*ph().b);
function propVal(pid){let v=0;for(const p of PROPS){const s=S.props[p];if(s.owner!==pid||s.mort)continue;v+=CELLS[p].price;if(CELLS[p].t==='ent')v+=s.level*CELLS[p].up}return v}
// лимит — точная сумма по своду (100 + 50% имущества); целые жетоны отсекает canBorrow. Округлять сам лимит нельзя: от него считается порог надбавки 60%
// лимит; card — для прогноза на другую карту экономики (у «Банковского кризиса» лимиты вдвое меньше)
function limit(pid,card){let l=100+.5*propVal(pid);if((card||eco()).half)l/=2;return l}
const debt=p=>p.loans.length*100;
const canBorrow=p=>p.ext?0:Math.max(0,Math.floor((limit(p.id)-debt(p))/100));
// ставка по плавающему кредиту сейчас: ставка фазы ± ключевая ставка из рыночного события (не ниже 5)
// ставка фазы с учётом настроек кредита (S.cr: add — надбавки по фазам, fix — фиксированная ставка относительно текущей)
const phR=n=>PHASES[n].r+(S.cr&&S.cr.add&&S.cr.add[n]||0);
const fixAdd=()=>S.cr&&S.cr.fix!==undefined?S.cr.fix:-5;
const rate=()=>Math.max(5,phR(eco().ph)+(S.mk&&S.mk.key||0));
const rateOf=l=>l.fixed||rate();
function holderOf(pos){const rc=S.contracts.find(x=>x.kind==='rent'&&x.pos===pos);
 return rc?rc.b:(S.props[pos]?S.props[pos].owner:-1)}
function fee(pos,payer){const c=CELLS[pos],s=S.props[pos];
 if(!s||s.owner<0||s.mort||holderOf(pos)===payer.id)return 0;let f=0;
 if(c.t==='ent'){f=c.fee[s.level];if(s.level===0&&owns(s.owner,c.group))f*=2;if(P(s.owner).marketing===pos)f*=2}
 else if(c.t==='log'){const n=LOGS.filter(p=>S.props[p].owner===s.owner&&!S.props[p].mort).length;f=(S.logFee||[0,30,60,120,240])[n]}
 else if(c.t==='util'){f=Math.max(20,(S.utilK||10)*levels(payer.id));if(UTILS.every(p=>S.props[p].owner===s.owner))f*=2;if(S.mk&&S.mk.util)f*=2}
 return c10(f*ph().m)}
function netWorth(p){if(p.bankrupt)return 0;let v=p.cash-debt(p)-p.investorDue;
 for(const pos of PROPS){const s=S.props[pos];if(s.owner!==p.id)continue;v+=s.mort?CELLS[pos].price/2:CELLS[pos].price;if(CELLS[pos].t==='ent')v+=s.level*CELLS[pos].up}
 for(const g in GROUPS)if(owns(p.id,g))v+=100;return Math.round(v)}
// ---- учёт денег ----
// Каждое изменение наличных проходит через mv() со статьёй — из этого строятся отчёты.
// Статьи (знак: + приход, − расход):
//  операционные: mgmt управление, rev выручка, feeIn/feeOut плата клиентов, upkeep содержание, taxI/taxP налоги,
//    rentIn/rentOut аренда, partIn/partOut доли партнёров, newsIn/newsOut новости, audit штраф, start точная остановка, reserve резерв карты
//  инвестиционные: buy покупки, build стройка, lvlSell продажа уровней, mort залог, unmort выкуп,
//    assetIn/assetOut продажа и покупка у игроков, optIn/optOut опционы, stakeIn вклад партнёра
//  финансовые: loanIn кредиты, loanOut погашение, interest проценты, premium надбавка, early проценты при погашении,
//    investIn/investOut инвестор (новость)
const CAT={mgmt:'Управление',rev:'Выручка',feeIn:'Плата клиентов получена',feeOut:'Плата клиентов уплачена',upkeep:'Содержание',
 taxI:'Налог на прибыль',taxP:'Налог на имущество',rentIn:'Аренда получена',rentOut:'Аренда уплачена',partIn:'Доля от партнёрств',partOut:'Доля партнёрам',
 newsIn:'Новости: доход',newsOut:'Новости: расход',audit:'Штраф аудита',start:'Точная остановка',reserve:'Резерв карты',
 buy:'Покупки у банка',build:'Стройка',lvlSell:'Продажа уровней',mort:'Залог',unmort:'Выкуп из залога',assetIn:'Продажа имущества игрокам',
 assetOut:'Покупка у игроков',optIn:'Опционы: премии получены',optOut:'Опционы: премии уплачены',stakeIn:'Вклады партнёров получены',stakeOut:'Вклады в чужие предприятия',
 loanIn:'Кредиты взяты',loanOut:'Кредиты погашены',interest:'Проценты',premium:'Надбавка за долг',early:'Проценты при погашении',
 san:'Санация: компенсация',investIn:'Инвестор: получено',investOut:'Инвестор: возврат',other:'Прочее (банкротство)'};
const GROUP_OF={operating:['mgmt','rev','feeIn','feeOut','upkeep','taxI','taxP','rentIn','rentOut','partIn','partOut','newsIn','newsOut','audit','start','reserve'],
 investing:['buy','build','lvlSell','mort','unmort','assetIn','assetOut','optIn','optOut','stakeIn','stakeOut','san'],
 financing:['loanIn','loanOut','interest','premium','early','investIn','investOut','other']};
function mv(p,amt,cat){amt=Math.round(amt);if(!amt)return;p.cash+=amt;const l=p.led||(p.led={});l[cat]=(l[cat]||0)+amt}
// по предприятию: сколько в него вложено и сколько оно принесло его владельцу
function stat(p,pos,inv,inc){if(pos==null||pos<0)return;const st=p.pst||(p.pst={});const e=st[pos]||(st[pos]={inv:0,inc:0});e.inv+=inv||0;e.inc+=inc||0}
// ---- платежи ----
// Платёж по правилам обязателен. Если наличных не хватает — платёж встаёт в очередь S.due, и игрок
// сам решает, чем добрать: кредит, залог, продажа уровней или имущества. Пока очередь не пуста,
// другие действия недоступны. В конце партии (S.auto) — как раньше, автоматически.
// d: {cat, cat2 (статья получателя), pos (предприятие, за которое платят)}
function pay(p,amount,to,why,d){amount=Math.round(amount);if(amount<=0)return true;d=d||{};
 if(S.auto)return payAuto(p,amount,to,why,d);
 const hasDue=(S.due||[]).some(x=>x.pid===p.id);
 if(!hasDue&&p.cash>=amount){settle1(p,{amount,to:to?to.id:-1,why,cat:d.cat,cat2:d.cat2,pos:d.pos});return true}
 S.due=S.due||[];S.due.push({pid:p.id,amount,to:to?to.id:-1,why,cat:d.cat||'other',cat2:d.cat2||'',pos:d.pos==null?-1:d.pos});
 L('⏳ '+p.name+' должен заплатить '+fmt(amount)+' ('+why+'), наличных не хватает — добирает деньги');return true}
function settle1(p,x){mv(p,-x.amount,x.cat||'other');
 if(x.to>=0){const q=P(x.to);mv(q,x.amount,x.cat2||'other');if(x.pos>=0&&x.cat2==='feeIn')stat(q,x.pos,0,x.amount)}
 L(p.name+' платит '+fmt(x.amount)+(x.to>=0?' → '+P(x.to).name:'')+' ('+x.why+')')}
function dueOf(p){return(S.due||[]).filter(x=>x.pid===p.id)}
function dueSum(p){return dueOf(p).reduce((a,x)=>a+x.amount,0)}
// Сколько ещё можно добыть кредитом, залогом и продажей уровней — считается на копии партии
function maxRaise(p){const save=S;S=JSON.parse(JSON.stringify(save));let g=0;
 try{const q=P(p.id);const c0=q.cash;raise(q,1e9);g=q.cash-c0}finally{S=save}return g}
// Старое правило: добрать автоматически, затем реструктуризация, затем банкротство
function payAuto(p,amount,to,why,d){
 if(p.cash<amount)raise(p,amount-p.cash);
 if(p.cash<amount&&!p.ext)restructLoans(p,amount-p.cash);
 if(p.cash>=amount){settle1(p,{amount,to:to?to.id:-1,why,cat:d.cat,cat2:d.cat2,pos:d.pos==null?-1:d.pos});return true}
 if(to)mv(to,p.cash,d.cat2||'other');mv(p,-p.cash,d.cat||'other');L('✖ '+p.name+' банкрот ('+why+')');goBankrupt(p);return false}
function restructLoans(p,short){const k=Math.ceil(short/100);for(let i=0;i<k;i++)p.loans.push({fixed:0});mv(p,k*100,'loanIn');p.ext=true;
 L('⚠ '+p.name+': реструктуризация долга — банк выдаёт '+k+' жетон(ов) сверх лимита, внешнее управление')}
const afford=(p,sum)=>p.cash+canBorrow(p)*100>=sum;
// свод v1.4: добровольная трата сверх наличных — только с явного согласия на кредит (в действии credit:true); иначе объясняем
const needCr=(p,sum,a)=>p.cash<sum&&!(a&&a.credit)?'Не хватает наличных: нужно '+fmt(sum)+', у вас '+fmt(p.cash)+'. Недостающее можно взять в кредит: '+Math.ceil((sum-p.cash)/100)+' × 100':'';
function charge(p,sum,cat,pos){if(!afford(p,sum))return false;if(p.cash<sum)borrow(p,Math.ceil((sum-p.cash)/100));mv(p,-sum,cat||'buy');
 if(pos!=null)stat(p,pos,sum,0);return true}
function borrow(p,k,fixed,over){if(fixed===undefined)fixed=(p.id===S.active&&p.atBank)||0;
 if(!over)k=Math.min(k,canBorrow(p));if(k<=0)return 0;
 for(let i=0;i<k;i++)p.loans.push(over?{fixed:fixed||0,soft:1}:{fixed:fixed||0});/* soft — льготный кредит с новостной карты */mv(p,k*100,'loanIn');
 L(p.name+' берёт кредит '+fmt(k*100)+(fixed?' под '+fixed+'% фиксированных':' по плавающей ставке'));return k}
// Погашение до своего отчётного периода: 100 за жетон плюс его проценты текущей фазы сразу —
// иначе кредит «на один ход» был бы бесплатным. Гасится самый дорогой жетон.
function repayCost(p){if(!p.loans.length)return 0;return 100+Math.max(...p.loans.map(rateOf))}   // без изменения состояния: зовут и экраны
function repay(p,k){let n=0,fee=0;p.loans.sort((a,b)=>rateOf(b)-rateOf(a));
 while(n<k&&p.loans.length){const c=100+rateOf(p.loans[0]);if(p.cash<c)break;p.loans.shift();mv(p,-100,'loanOut');mv(p,-(c-100),'early');fee+=c-100;n++}
 if(n)L(p.name+' гасит кредит '+fmt(n*100)+' и платит проценты '+fmt(fee));return n}
function grpHasLv(g,pid){return GROUPS[g].some(x=>S.props[x].owner===pid&&S.props[x].level>0)}
// v1.2: пока на предприятие отрасли действует опцион, холдинг в этой отрасли не строится (опцион — обещание продать)
function optionOnGroup(g){return S.contracts.some(c=>c.kind==='opt'&&CELLS[c.pos].t==='ent'&&CELLS[c.pos].group===g)}
function lockedByHolding(pos){const c=CELLS[pos];if(c.t!=='ent')return false;
 return GROUPS[c.group].some(x=>S.props[x].level===3)}
// СПОРНО (упрощение, как в прототипе): порядок выбирает игрок; здесь — кредит, залог, продажа уровней
function raise(p,need){if(need<=0)return;
 const k=Math.min(Math.ceil(need/100),canBorrow(p));if(k>0){borrow(p,k);need-=k*100}
 if(need<=0)return;
 const mine=PROPS.filter(x=>S.props[x].owner===p.id);
 for(const x of mine.filter(x=>!S.props[x].mort&&!(CELLS[x].t==='ent'&&grpHasLv(CELLS[x].group,p.id)))){
  if(need<=0)break;S.props[x].mort=true;mv(p,CELLS[x].mort,'mort');need-=CELLS[x].mort;L(p.name+' закладывает '+CELLS[x].n)}
 while(need>0){const lv=mine.filter(x=>CELLS[x].t==='ent'&&S.props[x].level>0).sort((a,b)=>S.props[b].level-S.props[a].level);
  if(!lv.length)break;const x=lv[0];S.props[x].level--;mv(p,CELLS[x].up/2,'lvlSell');stat(p,x,-CELLS[x].up/2,0);need-=CELLS[x].up/2;L(p.name+' продаёт уровень: '+CELLS[x].n)}
 for(const x of mine){if(need<=0)break;const s=S.props[x];
  if(s.mort||(CELLS[x].t==='ent'&&s.level>0))continue;
  s.mort=true;mv(p,CELLS[x].mort,'mort');need-=CELLS[x].mort;L(p.name+' закладывает '+CELLS[x].n)}}
function goBankrupt(p){p.bankrupt=true;if(p.cash)mv(p,-p.cash,'other');p.loans=[];p.ext=false;p.investorDue=0;
 S.due=(S.due||[]).filter(x=>x.pid!==p.id);
 const mine=PROPS.filter(x=>S.props[x].owner===p.id);
 mine.forEach(x=>S.props[x]={owner:-1,level:0,mort:false});
 S.contracts=S.contracts.filter(c=>c.a!==p.id&&c.b!==p.id);
 if(S.offer&&(S.offer.from===p.id||S.offer.to===p.id))S.offer=null;
 S.players.forEach(q=>{if(q.marketing>=0&&S.props[q.marketing].owner!==q.id)q.marketing=-1});
 p.news.forEach(id=>S.newsDisc.push(NEWS.findIndex(c=>c.id===id)));p.news=[];
 S.aucQueue=(S.aucQueue||[]).concat(mine);
 L(p.name+' выбывает: '+(mine.length?'имущество ('+mine.length+') по очереди уходит на аукцион':'имущества нет'))}
function transferOwner(pos,to){const old=S.props[pos].owner;S.props[pos].owner=to;
 S.contracts.forEach(c=>{if(c.pos===pos&&c.a===old)c.a=to});
 S.contracts=S.contracts.filter(c=>!(c.pos===pos&&c.a===c.b));
 if(old>=0&&P(old).marketing===pos)P(old).marketing=-1}
// ---- отчётный период ----
// Прогноз для панели игрока: то же, что quarter, но без изменений состояния
function quarterCalc(p,final,phaseName,ecoCard){
 const E=ecoCard||eco(),M=PHASES[phaseName||E.ph].m,R=phaseName&&phaseName!==eco().ph||ecoCard&&ecoCard!==eco()?phR(phaseName||E.ph):rate();let rev=0;
 const rentOut={};S.contracts.forEach(c=>{if(c.kind==='rent'&&c.pos>=0)rentOut[c.pos]=c});
 for(const pos of ENT_POS){const s=S.props[pos];if(s.mort)continue;
  const rc=rentOut[pos];const holder=rc?rc.b:s.owner;if(holder!==p.id)continue;
  const g=CELLS[pos].group;const k=E.rev[g]!==undefined?E.rev[g]:1;rev+=CELLS[pos].rev[s.level]*k}
 let fix=0;
 for(const pos of LOGS)if(S.props[pos].owner===p.id&&!S.props[pos].mort)fix+=20;
 for(const pos of UTILS)if(S.props[pos].owner===p.id&&!S.props[pos].mort)fix+=20*(E.util||1);
 const entRev=rev;rev=c10((entRev+fix)*M);
 let up=0;
 for(const pos of ENT_POS){const s=S.props[pos];const rc=rentOut[pos];const holder=rc?rc.b:s.owner;
  if(holder===p.id)up+=s.level*CELLS[pos].upkeep+(S.base&&!s.mort?S.base.ent[CELLS[pos].group]||0:0)}
 // базовое содержание (испытывается): плата за каждое незаложенное предприятие, логистику и ЖКХ — даже без уровней
 if(S.base){for(const pos of LOGS)if(S.props[pos].owner===p.id&&!S.props[pos].mort)up+=S.base.log||0;
  for(const pos of UTILS)if(S.props[pos].owner===p.id&&!S.props[pos].mort)up+=S.base.util||0}
 if(p.staff)up*=2;
 const int0=p.loans.reduce((a,l)=>a+(l.fixed||R),0);
 const lim=limit(p.id,E),over=debt(p)>PREMIUM_AT*lim;   // надбавка — и в финальном отчётном периоде, как в своде
 // свод v1.4: надбавка на каждый жетон — и плавающий, и фиксированный на «Банке»; без неё только льготный кредит
 const premium=over?PREMIUM*p.loans.filter(l=>!l.soft).length:0;
 const int=int0+premium;
 const mgmt=final?0:100;
 let rentIn=0,rentOutSum=0,partOut=0;
 for(const c of S.contracts){
  if(c.kind==='rent'&&c.b===p.id)rentOutSum+=c.sum;
  if(c.kind==='rent'&&c.a===p.id)rentIn+=c.sum;      // платит арендатор в свой квартал — здесь для справки
  if(c.kind==='part'&&c.a===p.id)partOut+=partIncome(c,M,E)}
 return {mgmt,entRev,fix,mult:M,rev,upkeep:up,interest:int,premium,investor:p.investorDue,rentPay:rentOutSum,partPay:partOut,rentIn,
  net:mgmt+rev-up-int-p.investorDue-rentOutSum-partOut}}
// Отчёт за круг: всё, что изменилось по статьям с прошлого отчётного периода (включая его платежи)
function closeLap(p){const now=p.led||{},m=p.qMark||{r:1,led:{}};const d={};
 for(const k in now){const v=now[k]-(m.led[k]||0);if(v)d[k]=v}
 S.qrep=S.qrep||{};const a=S.qrep[p.id]=S.qrep[p.id]||[];a.push({from:m.r,to:S.round,d});if(a.length>6)a.shift();
 p.qMark={r:S.round,led:Object.assign({},now)}}
function quarter(p,final){if(p.bankrupt)return;
 const q=quarterCalc(p,final);
 if(p.staff)p.staff=false;
 const income=q.mgmt+q.rev;mv(p,q.mgmt,'mgmt');mv(p,q.rev,'rev');
 // выручку раскладываем по предприятиям пропорционально — для отчёта «что окупилось»
 {const base=revShares(p,q);for(const pos in base)stat(p,+pos,0,base[pos])}
 const out=q.upkeep+q.interest+q.investor;const due=p.investorDue;p.investorDue=0;p.marketing=-1;
 // строка отчёта: сначала итог, затем слагаемые со знаками — чтобы сумма сходилась при проверке в уме
 {const net=income-out,parts=[];if(q.mgmt)parts.push('управление '+fmt(q.mgmt));
  parts.push('выручка '+fmt(q.rev)+(q.fix?' [('+fmt(q.entRev)+' предприятия + '+fmt(q.fix)+' логистика и ЖКХ) × '+String(q.mult).replace('.',',')+']':''));
  let t=parts.join(' + ');if(q.upkeep)t+=' − содержание '+fmt(q.upkeep);
  if(q.interest)t+=' − проценты '+fmt(q.interest)+(q.premium?' (из них надбавка за долг выше 60% лимита '+fmt(q.premium)+')':'');
  if(due)t+=' − инвестор '+fmt(due);
  L('📊 '+p.name+': '+(final?'финальный ':'')+'квартал '+(net<0?'−':'+')+fmt(Math.abs(net))+' = '+t)}
 if(q.upkeep>0)pay(p,q.upkeep,null,'содержание',{cat:'upkeep'});
 if(q.interest-q.premium>0)pay(p,q.interest-q.premium,null,'проценты по кредитам',{cat:'interest'});
 if(q.premium>0)pay(p,q.premium,null,'надбавка за долг выше 60% лимита',{cat:'premium'});
 if(due>0)pay(p,due,null,'возврат инвестору',{cat:'investOut'});
 for(const c of S.contracts.slice()){if(p.bankrupt)break;
  if(c.kind==='rent'&&c.b===p.id){pay(p,c.sum,P(c.a),'аренда: '+CELLS[c.pos].n,{cat:'rentOut',cat2:'rentIn'});if(!final&&c.term>0)c.term--}
  else if(c.kind==='part'&&c.a===p.id){const inc=partIncome(c);if(inc>0)pay(p,inc,P(c.b),'доля партнёра: '+CELLS[c.pos].n,{cat:'partOut',cat2:'partIn'});if(!final&&c.term>0)c.term--}}
 S.contracts=S.contracts.filter(c=>c.term!==0);
 S.lastQ=S.lastQ||{};S.lastQ[p.id]={r:S.round,income,out,final:!!final,q:{mgmt:q.mgmt,rev:q.rev,upkeep:q.upkeep,interest:q.interest,premium:q.premium,investor:q.investor}};
 if(!final)closeLap(p)}
function revShares(p,q){const E=eco();const raw={};let sum=0;
 const rentOut={};S.contracts.forEach(c=>{if(c.kind==='rent')rentOut[c.pos]=c});
 for(const pos of ENT_POS){const s=S.props[pos];if(s.mort)continue;const rc=rentOut[pos];if((rc?rc.b:s.owner)!==p.id)continue;
  const k=E.rev[CELLS[pos].group]!==undefined?E.rev[CELLS[pos].group]:1;raw[pos]=CELLS[pos].rev[s.level]*k;sum+=raw[pos]}
 for(const pos of LOGS)if(S.props[pos].owner===p.id&&!S.props[pos].mort){raw[pos]=20;sum+=20}
 for(const pos of UTILS)if(S.props[pos].owner===p.id&&!S.props[pos].mort){raw[pos]=20*(E.util||1);sum+=raw[pos]}
 const out={};if(sum>0)for(const pos in raw)out[pos]=Math.round(q.rev*raw[pos]/sum);return out}
function partIncome(c,M,E){const s=S.props[c.pos];if(!s||s.mort)return 0;
 E=E||eco();const g=CELLS[c.pos].group;const k=E.rev[g]!==undefined?E.rev[g]:1;
 return c10(CELLS[c.pos].rev[s.level]*k*(M===undefined?ph().m:M)*c.pct/100)}
// ---- ход ----
function startTurn(){
 const p=act();
 if(p.bankrupt){return endTurn()}
 p.built={};p.fast=false;p.fastPos=-1;p.sub=false;p.atBank=0;p.soft=0;p.react=false;
 if(p.ext&&debt(p)<=limit(p.id)){p.ext=false;L(p.name+' выходит из внешнего управления')}
 // Свод v1.3: когда в руке осталась одна карта, она не играется — в начале хода все 8 карт возвращаются в руку.
 // Иначе 8 карт = 44 шага и конец каждого цикла у всех один и тот же (клетки 4, 8, 12, 16). refillAt:0 — старое правило (для сравнения в симуляторе).
 if(p.hand.length<=(S.refillAt===undefined?1:S.refillAt)){p.hand=p.discard.concat(p.hand).sort((a,b)=>a-b);p.discard=[];p.reserveUsed=false;L(p.name+' возвращает карты в руку');ev({k:'cycle',pid:p.id})}
 S.pend=null;
 if(p.audit){p.audit=false;S.stage='audit';return}
 if(p.skipMove){p.skipMove=false;L(p.name+' пропускает ход: заплатил налог на налоговой проверке');S.stage='free';return}
 S.stage='card';
}
function move(p,steps){
 const from=p.pos;p.pos=(p.pos+steps)%40;
 if(from+steps>=40){quarter(p);if(p.bankrupt)return endTurn()}
 if(p.pos===0){mv(p,50,'start');L(p.name+': точная остановка на отчётном периоде, +50')}
 S.stage='act';resolveCell();
}
function resolveCell(){
 const p=act(),c=CELLS[p.pos];
 L(p.name+' на клетке «'+c.n+'»');
 if(['ent','log','util'].includes(c.t)){
  const s=S.props[p.pos];
  if(s.owner<0){if(p.ext)return startAuction(p.pos,'внешнее управление, покупка невозможна');
   S.stage='buy';return}
  const hold=holderOf(p.pos);
  if(hold!==p.id){const f=fee(p.pos,p);
   if(f>0){const getter=P(hold);
    if(!pay(p,f,getter,'плата клиента'+(hold!==s.owner?' (аренда)':''),{cat:'feeOut',cat2:'feeIn',pos:p.pos}))return endTurn()}
   else L('Платить нечего');}
  else L('Это предприятие ведёте вы — платить не нужно');
  S.stage='free';return}
 if(c.t==='news'){S.stage='news';return}
 if(c.t==='biz'){S.stage='biz';return}
 if((c.t==='taxI'||c.t==='taxP')&&S.mk&&S.mk.taxFree){L('Налоговые каникулы — налог не взимается');S.stage='free';return}
 if(c.t==='taxI'){const t=Math.max(20,c10(p.cash*.1));if(!pay(p,t,null,'налог на прибыль',{cat:'taxI'}))return endTurn();S.stage='free';return}
 // налог на имущество — только с 22 предприятий отраслей; логистика и ЖКХ им не облагаются (правила 1.2)
 if(c.t==='taxP'){const t=taxPAmt(p);if(!pay(p,t,null,'налог на имущество',{cat:'taxP'}))return endTurn();S.stage='free';return}
 if(c.t==='goaudit'){p.tcN=(p.tcN||0)+1;
  // «Налоговая проверка» (испытывается): old — на «Аудит» и в следующий ход штраф 100 или пропуск движения; move — только перенос; choice — выбор: перенос или налог на имущество
  if(S.taxCheck==='choice'){if(S.mk&&S.mk.taxFree){L('Налоговые каникулы — проверка без последствий');S.stage='free';return}
   S.stage='taxcheck';L(p.name+': налоговая проверка — на «Аудит» или налог на имущество '+fmt(taxPAmt(p)));return}
  p.pos=10;if(S.taxCheck!=='move')p.audit=true;L(p.name+' отправляется на «Аудит»');S.stage='free';return}
 if(c.t==='bank'){const fr=Math.max(5,rate()+fixAdd());p.atBank=fr;
  L('🏦 '+p.name+' на клетке «Банк»: в этот ход новые кредиты под '+fr+'% фиксированных, старые можно рефинансировать');
  S.stage='free';return}
 S.stage='free';
}
function endTurn(){
 S.pend=null;S.pickFree=null;S.pickMine=null;S.offer=null;
 if(S.mq&&S.mq.length){S.mq=[];L('Приватизация не состоялась: ход закончился')}
 const cur=act();cur.atBank=0;cur.soft=0;cur.sub=false;cur.fast=false;
 if(alive().length<2){S.aucQueue=[];return finish()}
 if(S.aucQueue&&S.aucQueue.length)return startAuction(S.aucQueue.shift(),'банкротство','end');
 const n=S.players.length;let k=1,nx=(S.active+1)%n;
 while(P(nx).bankrupt&&k<n){nx=(nx+1)%n;k++}
 if(nx<=S.active){
  if(S.round>=S.rounds)return finish();
  snapWorth();S.round++;
  S.contracts=S.contracts.filter(c=>!(c.kind==='opt'&&c.until&&S.round>c.until));
  if(phaseDue())phaseShift()}
 S.active=nx;
 if(S.sanDue){S.sanDue=false;if(sanStart(null))return}
 startTurn();
}
function snapWorth(){S.hist=S.hist||[];S.hist.push({r:S.round,w:S.players.map(netWorth)})}
function finish(){
 S.auto=true;   // финальные платежи — автоматически, выбирать уже нечего
 alive().forEach(p=>quarter(p,true));S.aucQueue=[];S.auc=null;S.due=[];snapWorth();
 S.over=true;S.stage='over';
 const res=S.players.map(x=>({id:x.id,v:netWorth(x)})).sort((a,b)=>b.v-a.v||P(b.id).cash-P(a.id).cash);
 S.result=res;L('🏁 Партия окончена. Победитель — '+P(res[0].id).name+' ('+fmt(res[0].v)+')')}
// ---- аукцион ----
const aucStart=pos=>c10(CELLS[pos].price*(eco().ph==='Кризис'?.3:.5));
// o: {start — своя стартовая цена, seller — игрок, который продаёт своё (торги), или −1 — продаёт банк}
function startAuction(pos,why,then,o){o=o||{};
 const start=o.start||aucStart(pos),seller=o.seller>=0?o.seller:-1;
 S.auc={pos,bid:start-10,start,leader:-1,turn:(S.active+1)%S.players.length,out:seller>=0?[seller]:[],why,then:then||'',seller,hist:[]};
 S.stage='auction';L('🔨 '+(seller>=0?'Торги: '+P(seller).name+' продаёт ':'Аукцион: ')+CELLS[pos].n+', старт '+fmt(start)+' ('+why+')');
 aucStep()}
function aucNext(step){const a=S.auc;return a.leader<0?(a.start||aucStart(a.pos)):a.bid+(step||10)}
function aucStep(){
 const a=S.auc;if(!a)return;const n=S.players.length;
 const live=S.players.filter(p=>!p.bankrupt&&!p.ext&&!a.out.includes(p.id)&&p.id!==a.leader);
 if(!live.length)return aucEnd();
 let k=0,t=a.turn;
 while(k<n&&(P(t).bankrupt||P(t).ext||a.out.includes(t)||t===a.leader)){t=(t+1)%n;k++}
 if(k>=n)return aucEnd();
 a.turn=t}
function aucEnd(){const a=S.auc;const sel=a.seller>=0?P(a.seller):null;
 if(a.leader<0){L('Ставок нет, '+CELLS[a.pos].n+(sel?' остаётся у '+sel.name:' остаётся у банка'))}
 else{const w=P(a.leader);
  if(sel){if(S.props[a.pos].owner!==sel.id||lockedByHolding(a.pos))L('Лот снят: '+CELLS[a.pos].n+' уже нельзя продать');
   else if(charge(w,a.bid,'assetOut',a.pos)){mv(sel,a.bid,'assetIn');stat(sel,a.pos,0,a.bid);transferOwner(a.pos,w.id);
    L('🔨 '+w.name+' покупает на торгах '+CELLS[a.pos].n+' у '+sel.name+' за '+fmt(a.bid))}
   else L('У '+w.name+' не хватило денег, лот снят')}
  else if(charge(w,a.bid,'buy',a.pos)){S.props[a.pos].owner=w.id;L('🔨 '+w.name+' выигрывает '+CELLS[a.pos].n+' за '+fmt(a.bid))}
  else L('У '+w.name+' не хватило денег, лот снят')}
 const then=a.then;S.auc=null;
 if(a.ret&&a.ret!=='free'){S.stage=a.ret;return}   // торги при долге посреди решения о покупке — вернуться к нему
 if(then==='end'){S.stage='free';return endTurn()}
 toFree()}
// ---- рыночные события (новости t:2) ----
// карта события «до смены фазы» лежит у маркера фазы (S.mkCards) и уходит в сброс только со сменой фазы
// события для оповещений на экране и телефонах: смена фазы, рыночное событие, новый цикл карт (последние 12)
// ---- санация (v1.4): в начале каждой фазы Кризиса каждый игрок, у кого больше 2 объектов, отдаёт банку один объект на выбор ----
// выбирают все одновременно и втайне; нельзя отдать объект из отрасли с холдингом; sanMode 'ent' — логистику и ЖКХ отдавать нельзя (для сравнения в симуляторе)
// компенсация — 50% цены и уровней (заложенный — без компенсации, залог снимается); объект становится свободным
const SAN_MIN=3;
const taxPAmt=(p)=>10*entCnt(p.id)+20*levels(p.id);
function sanObjs(p){const mine=PROPS.filter(x=>S.props[x].owner===p.id);if(mine.length<SAN_MIN)return[];
 return mine.filter(x=>!lockedByHolding(x)&&(S.sanMode!=='ent'||CELLS[x].t==='ent'))}
function sanComp(x){const s=S.props[x];if(s.mort)return 0;return c10((CELLS[x].price+(CELLS[x].t==='ent'?s.level*CELLS[x].up:0))/2)}
// сколько теряет игрок, отдав объект: капитал минус компенсация, плюс «связка» (своя отрасль, логистика, ЖКХ) — для автовыбора и ботов
function sanLoss(p,x){const c=CELLS[x],s=S.props[x];let v=(s.mort?c.price/2:c.price+(c.t==='ent'?s.level*c.up:0))-sanComp(x);
 if(c.t==='ent'){const g=GROUPS[c.group];const k=g.filter(y=>S.props[y].owner===p.id).length;if(k===g.length)v+=100;else if(k>=2)v+=60}
 else if(c.t==='log')v+=40*(LOGS.filter(y=>S.props[y].owner===p.id).length-1);
 else if(UTILS.every(y=>S.props[y].owner===p.id))v+=60;
 return v}
// насколько ровно упадёт капитал (с потерей +100 за целую отрасль) — для подсказки на телефоне
function sanWorthLoss(p,x){const c=CELLS[x],s=S.props[x];let v=(s.mort?c.price/2:c.price+(c.t==='ent'?s.level*c.up:0))-sanComp(x);
 if(c.t==='ent'&&owns(p.id,c.group))v+=100;return v}
function sanAuto(p){const xs=sanObjs(p);return xs.length?xs.slice().sort((a,b)=>sanLoss(p,a)-sanLoss(p,b))[0]:-1}
function sanStart(ret){const need=alive().filter(p=>sanObjs(p).length).map(p=>p.id);
 if(!need.length){L('🏦 Санация: отдавать некому');return false}
 S.san={need,pick:{},ret:ret||''};S.stage='san';ev({k:'sanStart'});
 L('🏦 Кризис — санация: '+need.map(i=>P(i).name).join(', ')+' отдают банку по одному объекту');return true}
function sanApply(){const sa=S.san,list=[];
 for(const id of sa.need){const p=P(id),x=sa.pick[id],c=sanComp(x);
  if(c){mv(p,c,'san');stat(p,x,0,c)}
  S.props[x]={owner:-1,level:0,mort:false};S.contracts=S.contracts.filter(k=>k.pos!==x);if(p.marketing===x)p.marketing=-1;
  list.push({pid:id,pos:x,comp:c});L('🏦 '+p.name+' отдаёт банку «'+CELLS[x].n+'»'+(c?', компенсация '+fmt(c):' (было в залоге — без компенсации)'))}
 ev({k:'san',list});S.san=null;
 if(sa.ret)S.stage=sa.ret;else startTurn()}
function ev(o){S.evN=(S.evN||0)+1;o.n=S.evN;o.r=S.round;(S.evs=S.evs||[]).push(o);if(S.evs.length>12)S.evs.shift()}
// смена фазы: «Прогноз» становится «Сейчас», рыночные события заканчиваются (вызывается раз в 4 раунда; в песочнице — по кнопке)
// длина фазы: по умолчанию ровно 4 раунда. С S.eco.span=[a,b] — от a до b раундов с равными шансами, и заранее это
// нигде не хранится: в начале каждого раунда из «окна» смена происходит с шансом 1/(сколько вариантов осталось) —
// как карты «Конъюнктура» в настольной версии (одна «Смена фазы» среди «Без изменений», открываются по одной)
function phaseDue(){if(S.round<=1)return false;if(!S.eco.span)return (S.round-1)%4===0;
 const k=S.round-S.eco.since,[a,b]=S.eco.span;if(k<a)return false;if(k>=b)return true;return rnd(b-k+1)===0}
// что известно игрокам о смене фазы: n — какой раунд идёт фаза; next — смена в начале следующего раунда: 'no' | 'maybe' | 'sure'; left — сколько карт «Конъюнктура» ещё закрыто (шанс 1 из left)
function phaseInfo(){if(!S.eco.span){const n=(S.round-1)%4+1;return{n,fixed:true,next:n===4&&S.round<S.rounds?'sure':'no',left:0}}
 const n=S.round-S.eco.since+1,k=S.round+1-S.eco.since,[a,b]=S.eco.span;let next='no',left=0;
 if(S.round<S.rounds){if(k>=b){next='sure';left=1}else if(k>=a){next='maybe';left=b-k+1}}
 return{n,fixed:false,next,left,span:S.eco.span}}
function phaseShift(){const prev=S.eco.now;S.eco.now=S.eco.next;if(S.eco.span)S.eco.since=S.round;
 const ended=(S.mkCards||[]).map(i=>NEWS[i].n);ev({k:'phase',i:S.eco.now,prev,ended});
 if(S.mk&&Object.keys(S.mk).length){S.mk={};L('Рыночные события прошлой фазы перестают действовать')}
 if(S.mkCards&&S.mkCards.length){S.newsDisc.push(...S.mkCards);S.mkCards=[]}
 if(S.eco.cycle)S.eco.next=ecoDraw(nextPhase(ECO[S.eco.now].ph));
 else{if(!S.eco.deck.length)S.eco.deck=shuffle(ECO.map((e,i)=>i).filter(i=>i!==S.eco.now));S.eco.next=S.eco.deck.shift()}
 (S.eco.hist=S.eco.hist||[]).push({r:S.round,i:S.eco.now});
 L('🌐 Фаза экономики: '+eco().ph+' — «'+eco().n+'»');
 if(eco().ph==='Кризис'&&S.sanMode)S.sanDue=true}
function marketFire(p,ci){const c=NEWS[ci];S.mk=S.mk||{};S.mkCards=S.mkCards||[];S.mkN=(S.mkN||0)+1;
 if(c.id==='privat')S.newsDisc.push(ci);
 else{if(c.id==='rateUp'||c.id==='rateDown'){const old=S.mkCards.filter(i=>['rateUp','rateDown'].includes(NEWS[i].id));   // ставка: действует последнее событие
   S.mkCards=S.mkCards.filter(i=>!old.includes(i));S.newsDisc.push(...old)}
  S.mkCards.push(ci)}
 S.lastEv={n:c.n,d:c.d,r:S.round};L('📢 Рыночное событие «'+c.n+'»: '+c.d);ev({k:'mk',id:c.id,by:p.id});
 if(c.id==='privat')S.mq=(S.mq||[]).concat(['privat']);   // какое предприятие — решает игрок, когда закончит свою новость
 else if(c.id==='rateUp')S.mk.key=5;
 else if(c.id==='rateDown')S.mk.key=-5;
 else if(c.id==='taxHoliday')S.mk.taxFree=true;
 else if(c.id==='utilIndex')S.mk.util=true}
// карта на пустое место в ленте; рыночное событие срабатывает сразу, вместо него открывается следующая карта
function drawFeed(p){for(let i=0;i<40;i++){const ci=drawNews();if(NEWS[ci].t!==2)return ci;marketFire(p,ci)}return drawNews()}
function toFree(){S.stage='free';runMq()}
function runMq(){while(S.mq&&S.mq.length&&S.stage==='free'){S.mq.shift();
  if(!ENT_POS.some(x=>S.props[x].owner<0)){L('Приватизация: свободных предприятий нет');continue}
  S.stage='privat';return}}
// ---- новости ----
function drawNews(){if(!S.newsDeck.length){S.newsDeck=shuffle(S.newsDisc);S.newsDisc=[]}return S.newsDeck.shift()}
function applyNews(p,id){
 const cnt=gs=>gs.reduce((a,g)=>a+nOwn(p.id,GROUPS[g]),0);
 const card=NEWS.find(c=>c.id===id);L('Новость «'+card.n+'»: '+card.d);
 switch(id){
  case'goszakaz':mv(p,60*cnt(['Стройка','Металл']),'newsIn');break;
  case'export':mv(p,40*cnt(['Агро','Лес']),'newsIn');break;
  case'investor':mv(p,200,'investIn');p.investorDue+=250;break;
  case'rival':{const free=ENT_POS.filter(x=>S.props[x].owner<0);
   if(!free.length){L('Свободных предприятий нет');break}
   if(p.ext){L(p.name+' под внешним управлением — покупать нельзя');break}
   S.pickFree={price:.7};S.stage='pickfree';break}
  case'sanitary':pay(p,30*cnt(['Пищепром','Торговля']),null,'санпроверка',{cat:'newsOut'});break;
  case'eco':{const k=cnt(['Энергохимия','Металл']);if(k)pay(p,40*k,null,'эконадзор',{cat:'newsOut'});else mv(p,20,'newsIn');break}
  case'staff':p.staff=true;break;
  case'carriers':{const o=[...new Set(LOGS.map(x=>S.props[x].owner).filter(o=>o>=0&&o!==p.id&&!P(o).bankrupt))];
   for(const id of o){if(p.bankrupt)break;pay(p,20,P(id),'тарифы перевозчиков',{cat:'newsOut',cat2:'newsIn'})}break}
  case'softloan':p.soft=2;L(p.name+': в этот ход доступно до 2 кредитов под 5% сверх лимита');break;
  case'subsidy':p.sub=true;L(p.name+': следующий уровень в этот ход за половину цены');break;
  case'fastbuild':p.fast=true;p.fastPos=-1;L(p.name+': в этот ход одно предприятие можно поднять на 2 уровня');break;
  case'marketing':{const mine=ENT_POS.filter(x=>S.props[x].owner===p.id&&!S.props[x].mort);
   if(!mine.length){L('Нет своих предприятий');break}
   S.pickMine={what:'marketing'};S.stage='pickmine';break}}
}
function reserveBlock(p,id){
 if(id==='marketing'&&!ENT_POS.some(x=>S.props[x].owner===p.id&&!S.props[x].mort))return'Нет своих незаложенных предприятий';
 if((id==='subsidy'||id==='fastbuild')&&p.ext)return'Под внешним управлением строить нельзя';
 if(id==='subsidy'&&!ENT_POS.some(x=>canBuild(p,x)))return'Сейчас нечего строить';
 if(id==='fastbuild'&&!ENT_POS.some(x=>S.props[x].owner===p.id&&!S.props[x].mort&&S.props[x].level<2))return'Нет предприятия, которое можно поднять на 2 уровня';
 if(id==='subsidy'&&p.sub)return'Субсидия уже действует в этот ход';
 if(id==='fastbuild'&&p.fast)return'Ускоренная стройка уже действует в этот ход';
 return''}
// ---- стройка ----
const costOf=(p,pos)=>p.sub?c10(buildCost(pos)/2):buildCost(pos);
function canBuild(p,pos){const c=CELLS[pos],s=S.props[pos];
 if(!c||c.t!=='ent'||s.owner!==p.id||s.mort||p.ext)return false;
 const b=p.built[pos]||0;
 if(b>=2)return false;
 if(b===1&&!(p.fast&&(p.fastPos<0||p.fastPos===pos)))return false;
 if(s.level>=3)return false;
 if(s.level===2){if(!owns(p.id,c.group))return false;if(GROUPS[c.group].some(x=>S.props[x].mort))return false;
  if(ENT_POS.filter(x=>S.props[x].level===3).length>=GOLD)return false;if(optionOnGroup(c.group))return false}
 return true}
function buildWhy(p,pos){const c=CELLS[pos],s=S.props[pos];
 if(!c||c.t!=='ent')return'Строить можно только на предприятии';
 if(s.owner!==p.id)return'Это не ваше предприятие';if(s.mort)return'Предприятие в залоге';if(p.ext)return'Под внешним управлением строить нельзя';
 const b=p.built[pos]||0;if(b>=2||(b===1&&!(p.fast&&(p.fastPos<0||p.fastPos===pos))))return'В этот ход здесь уже строили';
 if(s.level>=3)return'Уровень максимальный';
 if(s.level===2){if(!owns(p.id,c.group))return'Холдинг — только когда вся отрасль ваша';if(GROUPS[c.group].some(x=>S.props[x].mort))return'В отрасли есть заложенное предприятие';
  if(ENT_POS.filter(x=>S.props[x].level===3).length>=GOLD)return'Золотые жетоны кончились';
  if(optionOnGroup(c.group))return'На предприятие этой отрасли действует опцион — холдинг строить нельзя, пока он не исполнен или не истёк'}
 return''}
function build(p,pos){if(!canBuild(p,pos))return false;const cost=costOf(p,pos);
 if(!charge(p,cost,'build',pos))return false;
 S.props[pos].level++;p.built[pos]=(p.built[pos]||0)+1;
 if(p.built[pos]===2)p.fastPos=pos;
 L(p.name+' строит: '+CELLS[pos].n+' → уровень '+S.props[pos].level+' за '+fmt(cost)+(p.sub?' (субсидия)':''));
 p.sub=false;return true}

// ================= новая партия =================
const PNAME=['Красный','Синий','Жёлтый','Зелёный','Чёрный'];
// cfg: {players:[{name,color,key}], rounds, seed}
function newGame(cfg){
 const bonus=[0,0,10,20,40];   /* v1.4: было 50/100/150 — после хода вслепую перекашивало партию в пользу поздних мест */const n=cfg.players.length;
 S={v:0,rs:(cfg.seed>>>0)||((Date.now()^0x5bd1e995)>>>0),round:1,rounds:cfg.rounds,stage:'card',active:0,pend:null,log:[],over:false,contracts:[],nextCid:1,
  props:{},players:cfg.players.map((p,i)=>({id:i,name:p.name||PNAME[i],color:p.color===undefined?i:p.color,key:p.key||'',cash:1500+(n>=4?bonus[i]:0),pos:0,
   hand:(cfg.cards||[2,3,4,5,6,7,8,9]).slice(),discard:[],reserveUsed:false,loans:[],news:[],audit:false,ext:false,bankrupt:false,
   investorDue:0,staff:false,marketing:-1,built:{},fast:false,fastPos:-1,sub:false,soft:0,atBank:0,react:false}))};
 S.blind=cfg.blind!==false;S.sanMode=cfg.sanation===undefined?'all':(cfg.sanation||'');S.taxCheck=cfg.taxCheck||'choice';   /* v1.4: «Налоговая проверка» — на «Аудит» или налог на имущество с пропуском хода; старые партии без поля — прежнее правило */if(cfg.credit)S.cr=JSON.parse(JSON.stringify(cfg.credit));if(cfg.base)S.base=JSON.parse(JSON.stringify(cfg.base));if(cfg.logFee)S.logFee=cfg.logFee.slice();if(cfg.utilK)S.utilK=cfg.utilK;S.pair=null;S.aucQueue=[];S.auc=null;S.pickFree=null;S.pickMine=null;S.lastQ={};S.result=null;S.logN=0;S.due=[];S.qrep={};S.hist=[];S.auto=false;
 S.players.forEach(p=>{p.start=p.cash;p.led={};p.pst={};p.qMark={r:1,led:{}}});
 PROPS.forEach(p=>S.props[p]={owner:-1,level:0,mort:false});
 // Свод v1.4: стартовая фаза случайна, дальше фазы идут циклом Подъём → Стабильность → Спад → Кризис → Подъём;
 // случайна только карта внутри фазы (отраслевой эффект). cfg.ecoCycle:false — старая перемешанная колода (для симулятора).
 if(cfg.ecoCycle===false){const d=shuffle(ECO.map((e,i)=>i));
  const k=d.findIndex(i=>ECO[i].ph==='Стабильность');const now=d.splice(k,1)[0];
  S.eco={deck:d,now,next:d.shift(),hist:[{r:1,i:now}]}}
 else{S.eco={cycle:true,decks:{},now:-1,next:-1,hist:[]};const ph0=CYCLE[rnd(4)];S.eco.now=ecoDraw(ph0);S.eco.next=ecoDraw(nextPhase(ph0));S.eco.hist.push({r:1,i:S.eco.now})}
 {const sp=cfg.phaseSpan===undefined?[3,6]:cfg.phaseSpan;if(sp){S.eco.span=sp.slice();S.eco.since=1}}   // свод v1.4: фаза длится 3–6 раундов; phaseSpan:false — ровно 4
 S.newsDeck=shuffle(NEWS_DECK.filter(i=>cfg.market!==false||NEWS[i].t!==2));S.deckN=S.newsDeck.length;S.refillAt=cfg.refillAt===undefined?1:cfg.refillAt;S.newsDisc=[];S.mk={};S.mkCards=[];S.mq=[];S.lastEv=null;S.offer=null;   // market:false — колода без рыночных событий (для симулятора)
 // в начальную ленту рыночные события не выкладываются: такую карту замешивают обратно
 S.feed=[];for(let i=0;S.feed.length<3&&i<60;i++){const ci=S.newsDeck.shift();if(NEWS[ci].t===2){S.newsDeck.push(ci);continue}S.feed.push(ci)}
 shuffle(S.newsDeck);
 L('Игра началась: игроков — '+n+', раундов — '+cfg.rounds+', фаза «'+eco().ph+'»');
 if(n>=4)S.players.forEach((p,i)=>{if(bonus[i])L(p.name+' получает стартовый бонус +'+bonus[i]+' за позднее место')});
 snapWorth();
 startTurn();
 return S}

// ================= действия =================
// Каждое действие: act(pid, {a:'...', ...}) → '' если выполнено, иначе текст причины отказа.
// При отказе состояние не меняется (ведущий откатывает по снимку).
function who(){if(S.stage==='san'&&S.san){const w=S.san.need.find(i=>S.san.pick[i]===undefined);return w===undefined?S.active:w}
 return S.stage==='auction'&&S.auc?S.auc.turn:S.stage==='blind'&&S.pair?S.pair.by:S.active}
// Свод v1.4: игрок предлагает две карты, следующий игрок вслепую выбирает, какой из них тот пойдёт
function reactWhy(p){if(S.over||S.auto)return'Партия окончена';if(p.bankrupt)return'Вы выбыли';if(p.id===S.active)return'В свой ход действуйте как обычно';
 if(!['card','blind'].includes(S.stage)||(S.due||[]).length)return'Действовать вне хода можно, пока соперник выбирает карты';
 if(p.react)return'Действие вне хода уже использовано в этом раунде';return''}
function nextAlive(id){const n=S.players.length;let k=(id+1)%n;while(P(k).bankrupt&&k!==id)k=(k+1)%n;return k}
const A={
 // --- санация: свой выбор можно менять, пока не выбрали все ---
 sanPick(p,a){if(S.stage!=='san'||!S.san)return'Сейчас не санация';if(!S.san.need.includes(p.id))return'Вас санация не касается';
  const x=+a.pos;if(!sanObjs(p).includes(x))return'Этот объект отдать нельзя';
  S.san.pick[p.id]=x;if(S.san.need.every(i=>S.san.pick[i]!==undefined))sanApply()},
 // --- налоговая проверка (вариант с выбором) ---
 taxGo(p){if(S.stage!=='taxcheck')return'Сейчас не налоговая проверка';p.pos=10;p.tcGo=(p.tcGo||0)+1;L(p.name+' отправляется на «Аудит»');S.stage='free'},
 taxPay(p){if(S.stage!=='taxcheck')return'Сейчас не налоговая проверка';const t=taxPAmt(p);if(p.cash<t)return'Не хватает наличных: нужно '+fmt(t);
  p.tcPay=(p.tcPay||0)+1;pay(p,t,null,'налог на имущество (налоговая проверка)',{cat:'taxP'});p.skipMove=true;L(p.name+' остаётся на месте и пропустит следующий ход');S.stage='free'},
 // --- аудит ---
 auditPay(p){if(S.stage!=='audit')return'Сейчас не аудит';if(!pay(p,100,null,'штраф аудита',{cat:'audit'}))return endTurn();S.stage='card'},
 auditSkip(p){if(S.stage!=='audit')return'Сейчас не аудит';L(p.name+' пропускает движение (аудит)');S.stage='free'},
 // --- ход картой ---
 card(p,a){if(S.stage!=='card')return'Сейчас не время выбирать карту';const n=+a.n;
  if(!p.hand.includes(n))return'Карты '+n+' нет в руке';
  if(S.blind&&p.hand.length>1)return'Выберите две карты — ход вслепую определит '+P(nextAlive(p.id)).name;
  const to=(p.pos+n)%40;S.pend={n,from:p.pos,to};S.stage='confirm'},
 back(p){if(S.stage!=='confirm')return'Нечего отменять';if(S.pend&&S.pend.blind)return'Карту выбрал соперник — ход не отменить';S.pend=null;S.stage='card'},
 pair(p,a){if(S.stage!=='card')return'Сейчас не время выбирать карты';if(!S.blind)return'Ход вслепую выключен';
  const c=(a.cards||[]).map(Number);if(c.length!==2||c[0]===c[1])return'Нужно выбрать две разные карты';
  if(!c.every(n=>p.hand.includes(n)))return'Таких карт нет в руке';
  const by=nextAlive(p.id);if(by===p.id)return'Некому выбирать';
  S.pair={c:shuffle(c.slice()),by};S.stage='blind';L(p.name+' предлагает две карты — '+P(by).name+' выбирает вслепую')},
 unpair(p){if(S.stage!=='blind'||p.id!==S.active)return'Нечего отменять';S.pair=null;S.stage='card';L(p.name+' забирает карты обратно')},
 blind(p,a){if(S.stage!=='blind'||!S.pair)return'Сейчас нечего выбирать';const i=+a.i;if(i!==0&&i!==1)return'Выберите одну из двух карт';
  const q=act(),n=S.pair.c[i];S.pair=null;S.pend={n,from:q.pos,to:(q.pos+n)%40,blind:true,by:p.id};S.stage='confirm';
  L(p.name+' выбирает вслепую: '+q.name+' ходит картой '+n)},
 confirm(p){if(S.stage!=='confirm'||!S.pend)return'Сначала выберите карту';const n=S.pend.n;
  p.hand.splice(p.hand.indexOf(n),1);p.discard.push(n);S.pend=null;
  L(p.name+' ходит картой '+n);move(p,n)},
 reserveCard(p,a){if(S.stage!=='card')return'Вернуть карту можно только перед ходом';const n=+a.n;
  if(p.reserveUsed)return'Резерв уже использован в этом круге карт';if(!p.discard.includes(n))return'Карты '+n+' нет в сбросе';
  if(p.cash<50)return'Нужно 50 наличными';
  pay(p,50,null,'резерв карты',{cat:'reserve'});p.discard.splice(p.discard.indexOf(n),1);p.hand.push(n);p.hand.sort((x,y)=>x-y);p.reserveUsed=true;
  L(p.name+' возвращает в руку карту '+n)},
 // --- покупка ---
 buy(p,a){if(S.stage!=='buy')return'Сейчас нечего покупать';const pos=p.pos,price=CELLS[pos].price;
  if(p.ext)return'Под внешним управлением покупать нельзя — откажитесь, предприятие уйдёт на аукцион';
  if(!afford(p,price))return'Не хватает денег даже с кредитом — откажитесь, предприятие уйдёт на аукцион';
  {const w=needCr(p,price,a);if(w)return w}
  charge(p,price,'buy',pos);S.props[pos].owner=p.id;L(p.name+' покупает '+CELLS[pos].n+' за '+fmt(price));S.stage='free'},
 decline(p){if(S.stage!=='buy')return'Сейчас нечего покупать';startAuction(p.pos,'отказ от покупки')},
 // --- аукцион (ходит S.auc.turn) ---
 bid(p,a){const au=S.auc;if(S.stage!=='auction'||!au)return'Аукциона нет';const step=a.step===50?50:10;
  if(step===50&&au.leader<0)return'Первая ставка — стартовая цена';
  const next=aucNext(step);if(!afford(p,next))return'Ставка '+fmt(next)+' не по средствам даже с кредитом';
  au.bid=next;au.leader=au.turn;(au.hist=au.hist||[]).push({p:au.turn,b:next});if(au.hist.length>12)au.hist.shift();
  L(p.name+' ставит '+fmt(au.bid));au.turn=(au.turn+1)%S.players.length;aucStep()},
 pass(p){const au=S.auc;if(S.stage!=='auction'||!au)return'Аукциона нет';au.out.push(au.turn);(au.hist=au.hist||[]).push({p:au.turn,pass:1});if(au.hist.length>12)au.hist.shift();L(p.name+' пасует');
  au.turn=(au.turn+1)%S.players.length;aucStep()},
 // --- новости ---
 news(p,a){if(S.stage!=='news')return'Сейчас не новости';const k=+a.k;if(!(k>=0&&k<3))return'Нет такой карты';
  const ci=S.feed[k];const card=NEWS[ci];L(p.name+' берёт новость «'+card.n+'»');
  if(card.t===1&&p.news.length<2){p.news.push(card.id);L('Карта уходит в резерв '+p.name)}
  else{S.newsDisc.push(ci);applyNews(p,card.id)}
  S.feed[k]=drawFeed(p);   // лента дополняется; рыночное событие сработает сразу
  if(p.bankrupt)return endTurn();
  if(S.stage==='news')toFree()},
 // --- деловой центр ---
 bizBuy(p,a){if(S.stage!=='biz')return'Сейчас не деловой центр';const x=+a.pos;
  if(!CELLS[x]||CELLS[x].t!=='ent'||S.props[x].owner>=0)return'Предприятие не свободно';if(p.ext)return'Под внешним управлением покупать нельзя';
  const price=c10(CELLS[x].price*1.2);if(!afford(p,price))return'Не хватает денег даже с кредитом: нужно '+fmt(price);{const w=needCr(p,price,a);if(w)return w}
  charge(p,price,'buy',x);S.props[x].owner=p.id;L(p.name+' покупает через деловой центр '+CELLS[x].n+' за '+fmt(price));S.stage='free'},
 bizAuction(p,a){if(S.stage!=='biz')return'Сейчас не деловой центр';const x=+a.pos;
  if(!CELLS[x]||CELLS[x].t!=='ent'||S.props[x].owner>=0)return'Предприятие не свободно';startAuction(x,'деловой центр')},
 bizSkip(p){if(S.stage!=='biz')return'Сейчас не деловой центр';if(ENT_POS.some(x=>S.props[x].owner<0))return'Есть свободные предприятия: купите или выставьте на аукцион';S.stage='free'},
 // --- выбор на поле после новостей ---
 pickFree(p,a){if(S.stage!=='pickfree')return'Сейчас не выбор предприятия';const x=+a.pos;
  if(!CELLS[x]||CELLS[x].t!=='ent'||S.props[x].owner>=0)return'Предприятие не свободно';
  const price=c10(CELLS[x].price*.7);if(!afford(p,price))return'Не хватает денег даже с кредитом: нужно '+fmt(price);{const w=needCr(p,price,a);if(w)return w}
  charge(p,price,'buy',x);S.props[x].owner=p.id;L(p.name+' покупает '+CELLS[x].n+' за '+fmt(price)+' (банкротство конкурента)');S.pickFree=null;toFree()},
 pickMine(p,a){if(S.stage!=='pickmine')return'Сейчас не выбор предприятия';const x=+a.pos;
  if(!CELLS[x]||CELLS[x].t!=='ent'||S.props[x].owner!==p.id||S.props[x].mort)return'Нужно своё незаложенное предприятие';
  p.marketing=x;L(p.name+': маркетинговая кампания на '+CELLS[x].n);S.pickMine=null;toFree()},
 skip(p){if(S.stage!=='pickfree'&&S.stage!=='pickmine')return'Нечего пропускать';S.pickFree=null;S.pickMine=null;toFree()},
 // --- приватизация (рыночное событие): игрок, открывший карту, выбирает свободное предприятие ---
 privat(p,a){if(S.stage!=='privat')return'Сейчас не приватизация';const x=+a.pos;
  if(!CELLS[x]||CELLS[x].t!=='ent'||S.props[x].owner>=0)return'Предприятие не свободно';
  startAuction(x,'приватизация','',{start:c10(CELLS[x].price*.3)})},
 // --- свободные действия (только в стадии free) ---
 build(p,a){const x=+a.pos;const why=buildWhy(p,x);if(why)return why;if(!afford(p,costOf(p,x)))return'Не хватает денег даже с кредитом';{const w=needCr(p,costOf(p,x),a);if(w)return w}build(p,x)},
 sell(p,a){const x=+a.pos;if(!CELLS[x]||S.props[x].owner!==p.id||S.props[x].level<1)return'Продавать нечего';
  S.props[x].level--;mv(p,CELLS[x].up/2,'lvlSell');stat(p,x,-CELLS[x].up/2,0);L(p.name+' продаёт уровень: '+CELLS[x].n+' (+'+fmt(CELLS[x].up/2)+')')},
 mortgage(p,a){const x=+a.pos,s=S.props[x];if(!s||s.owner!==p.id)return'Это не ваш объект';if(s.mort)return'Уже в залоге';
  if(s.level>0)return'Сначала продайте уровни';if(lockedByHolding(x))return'В отрасли стоит холдинг';
  s.mort=true;mv(p,CELLS[x].mort,'mort');L(p.name+' закладывает '+CELLS[x].n+' (+'+fmt(CELLS[x].mort)+')')},
 unmortgage(p,a){const x=+a.pos,s=S.props[x];if(!s||s.owner!==p.id||!s.mort)return'Выкупать нечего';const c=c10(CELLS[x].price*.6);
  if(p.cash<c)return'Не хватает наличных: выкуп стоит '+fmt(c);mv(p,-c,'unmort');s.mort=false;L(p.name+' выкупает '+CELLS[x].n+' за '+fmt(c))},
 borrow(p){if(canBorrow(p)<1)return p.ext?'Внешнее управление':'Кредитный лимит исчерпан';borrow(p,1)},
 softloan(p){if(!(p.soft>0))return'Льготного кредита нет';borrow(p,1,5,true);p.soft--},
 refi(p){if(!p.atBank)return'Рефинансировать можно на клетке «Банк»';let n=0;
  p.loans.forEach(l=>{if(!l.fixed||l.fixed>p.atBank){l.fixed=p.atBank;n++}});if(!n)return'Нечего рефинансировать';
  L(p.name+' рефинансирует '+n+' кредит(ов) под '+p.atBank+'%')},
 repay(p){if(!p.loans.length)return'Кредитов нет';const c=repayCost(p);if(p.cash<c)return'Нужно '+fmt(c)+' наличными: 100 долга и '+fmt(c-100)+' процентов';repay(p,1)},
 play(p,a){const id=a.id;if(!p.news.includes(id))return'Такой карты в резерве нет';const why=reserveBlock(p,id);if(why)return why;
  p.news.splice(p.news.indexOf(id),1);S.newsDisc.push(NEWS.findIndex(c=>c.id===id));applyNews(p,id);
  if(p.bankrupt)return endTurn()},
 // Свод v1.4: одно действие вне своего хода за раунд — пока соперник выбирает карты (до того, как карта выбрана):
 // стройка одного уровня (можно по «Субсидии»), выкуп из залога или «Маркетинговая кампания»
 react(p,a){const why=reactWhy(p);if(why)return why;const k=a.kind,x=+a.pos,s=S.props[x];
  if(!s||s.owner!==p.id)return'Нужно своё предприятие';
  if(k==='build'){if(p.ext)return'Под внешним управлением строить нельзя';const keep=p.built;p.built={};const w=buildWhy(p,x);
   if(w){p.built=keep;return w}
   if(a.card==='subsidy'){if(!p.news.includes('subsidy')){p.built=keep;return'Субсидии в резерве нет'}p.sub=true}
   if(!afford(p,costOf(p,x))){p.built=keep;p.sub=false;return'Не хватает денег даже с кредитом'}
   {const w=needCr(p,costOf(p,x),a);if(w){p.built=keep;p.sub=false;return w}}
   if(a.card==='subsidy'){p.news.splice(p.news.indexOf('subsidy'),1);S.newsDisc.push(NEWS.findIndex(c=>c.id==='subsidy'))}
   L('⚡ '+p.name+' вне хода:');build(p,x);p.built={}}
  else if(k==='unmortgage'){if(!s.mort)return'Предприятие не в залоге';const c=c10(CELLS[x].price*.6);if(p.cash<c)return'Не хватает наличных: выкуп стоит '+fmt(c);
   L('⚡ '+p.name+' вне хода:');mv(p,-c,'unmort');s.mort=false;L(p.name+' выкупает '+CELLS[x].n+' за '+fmt(c))}
  else if(k==='marketing'){if(!p.news.includes('marketing'))return'Маркетинговой кампании в резерве нет';if(CELLS[x].t!=='ent'||s.mort)return'Нужно своё незаложенное предприятие';
   p.news.splice(p.news.indexOf('marketing'),1);S.newsDisc.push(NEWS.findIndex(c=>c.id==='marketing'));p.marketing=x;L('⚡ '+p.name+' вне хода: маркетинговая кампания на '+CELLS[x].n)}
  else return'Неизвестное действие вне хода';
  p.react=true},
 // Сделка с другим игроком — выполняется только после согласия партнёра (см. offer*); напрямую игрок её не вызывает.
 deal(p,a){const k=a.kind,q=P(+a.who),x=+a.pos,v=Math.max(0,Math.round(+a.sum||0)),t=Math.max(0,Math.round(+a.term||0));
  if(!q||q.id===p.id||q.bankrupt)return'Нет такого партнёра';const s=S.props[x];if(!s)return'Нет такого объекта';
  const sp=Math.max(0,Math.round(+a.strike||0)),pc=+a.pct===50?50:25;
  if(k==='sale'){if(s.owner!==p.id)return'Это не ваше предприятие';if(lockedByHolding(x))return'В отрасли стоит холдинг';
   if(q.ext)return q.name+' под внешним управлением';if(q.cash<v)return'У партнёра не хватает наличных';
   mv(q,-v,'assetOut');mv(p,v,'assetIn');stat(q,x,v,0);stat(p,x,0,v);transferOwner(x,q.id);L('🤝 '+p.name+' продаёт '+CELLS[x].n+' игроку '+q.name+' за '+fmt(v));return}
  if(k==='buy'){if(s.owner!==q.id)return'Предприятие не принадлежит партнёру';if(lockedByHolding(x))return'В отрасли стоит холдинг';
   if(p.ext)return'Под внешним управлением покупать нельзя';if(p.cash<v)return'Не хватает наличных';
   mv(p,-v,'assetOut');mv(q,v,'assetIn');stat(p,x,v,0);stat(q,x,0,v);transferOwner(x,p.id);L('🤝 '+p.name+' покупает '+CELLS[x].n+' у игрока '+q.name+' за '+fmt(v));return}
  if(k==='rent'){if(s.owner!==p.id||CELLS[x].t!=='ent')return'В аренду сдаётся только своё предприятие';
   if(S.contracts.some(c=>c.kind==='rent'&&c.pos===x))return'Уже сдано в аренду';
   S.contracts.push({id:S.nextCid++,kind:'rent',a:p.id,b:q.id,pos:x,sum:v,term:t||-1});
   L('🤝 Аренда: '+CELLS[x].n+' от '+p.name+' к '+q.name+' за '+fmt(v)+'/квартал'+(t?' на '+t+' кв.':', бессрочно'));return}
  if(k==='part'){if(s.owner!==p.id||CELLS[x].t!=='ent')return'В долю берут только на своём предприятии';
   if(S.contracts.filter(c=>c.kind==='part'&&c.pos===x).reduce((a2,c)=>a2+c.pct,0)+pc>100)return'Доли партнёров превысят 100%';
   if(q.cash<v)return'У партнёра не хватает наличных';
   mv(q,-v,'stakeOut');mv(p,v,'stakeIn');S.contracts.push({id:S.nextCid++,kind:'part',a:p.id,b:q.id,pos:x,sum:v,pct:pc,term:t||-1});
   L('🤝 Партнёрство: '+q.name+' вкладывает '+fmt(v)+' в '+CELLS[x].n+' за '+pc+'% выручки');return}
  if(k==='opt'){if(s.owner!==q.id)return'Предприятие не принадлежит партнёру';if(p.cash<v)return'Не хватает наличных на премию';
   if(t<S.round)return'Последний раунд опциона не может быть раньше текущего';
   if(lockedByHolding(x))return'В отрасли стоит холдинг — опцион на её предприятие продать нельзя, пока холдинг не продан банку';if(S.contracts.some(c=>c.kind==='opt'&&c.pos===x))return'Опцион уже выписан';
   mv(p,-v,'optOut');mv(q,v,'optIn');S.contracts.push({id:S.nextCid++,kind:'opt',a:q.id,b:p.id,pos:x,sum:v,strike:sp||CELLS[x].price,until:t});
   L('🤝 Опцион: '+p.name+' платит '+fmt(v)+' за право выкупить '+CELLS[x].n+' за '+fmt(sp||CELLS[x].price)+' по раунд '+t);return}
  return'Неизвестный вид сделки'},
 exercise(p,a){const c=S.contracts.find(x=>x.id===+a.cid&&x.kind==='opt'&&x.b===p.id);if(!c)return'Нет такого опциона';
  const sp=c.strike||CELLS[c.pos].price;const owner=P(S.props[c.pos].owner);
  if(p.ext)return'Под внешним управлением покупать нельзя';if(lockedByHolding(c.pos))return'В отрасли стоит холдинг';
  if(p.cash<sp)return'Не хватает наличных';
  S.contracts=S.contracts.filter(x=>x.id!==c.id);mv(p,-sp,'assetOut');mv(owner,sp,'assetIn');stat(p,c.pos,sp,0);stat(owner,c.pos,0,sp);transferOwner(c.pos,p.id);
  L('🤝 '+p.name+' исполняет опцион: '+CELLS[c.pos].n+' за '+fmt(sp))},
 // --- торги: продать своё всем желающим; стартовая цена = минимальная цена продавца ---
 lot(p,a){const ret=S.stage;if(ret!=='free'&&!(dueOf(p).length&&!['auction','privat','confirm','over'].includes(ret)))return'Выставить на торги можно в фазе свободных действий или когда не хватает денег на платёж';const x=+a.pos,s=S.props[x];
  if(!s||s.owner!==p.id)return'Это не ваш объект';if(lockedByHolding(x))return'В отрасли стоит холдинг — сначала продайте его банку';
  const min=c10(Math.max(10,+a.min||0));if(!(min>0))return'Укажите минимальную цену';
  if(!S.players.some(q=>q.id!==p.id&&!q.bankrupt&&!q.ext))return'Покупать некому';
  startAuction(x,'минимальная цена продавца','',{start:min,seller:p.id});S.auc.ret=ret},
 // --- переговоры: предложение → ответ партнёра (принять, отказаться, встречная сумма) ---
 offer(p,a){if(S.offer)return'Уже идёт другое предложение — дождитесь ответа';const w=talkWhy();if(w)return w;
  const q=P(+a.to);if(!q||q.id===p.id||q.bankrupt)return'Выберите партнёра';if(!OFFER_KINDS[a.kind])return'Выберите вид сделки';
  if(p.id!==S.active&&q.id!==S.active)return'Сделку заключают в ход одной из сторон: сейчас ходит '+act().name;
  const o={id:(S.nextOid||0)+1,from:p.id,to:q.id,kind:a.kind,pos:+a.pos,sum:Math.max(0,Math.round(+a.sum||0)),
   term:Math.max(0,Math.round(+a.term||0)),pct:+a.pct===50?50:25,strike:Math.max(0,Math.round(+a.strike||0)),wait:q.id};
  const r=dealCheck(o);if(r)return r;
  S.nextOid=o.id;S.offer=o;L('🤝 '+p.name+' предлагает '+q.name+': '+offerText(o))},
 offerAccept(p){const o=S.offer;if(!o)return'Предложений нет';if(o.wait!==p.id)return'Ответ сейчас не за вами';
  const w=talkWhy();if(w)return w;const r=dealCheck(o);if(r)return r;
  S.offer=null;L('✓ '+p.name+' принимает: '+offerText(o));runDeal(o)},
 offerReject(p){const o=S.offer;if(!o)return'Предложений нет';if(o.wait!==p.id)return'Ответ сейчас не за вами';
  S.offer=null;L('✗ '+p.name+' отказывается: '+offerText(o))},
 offerCounter(p,a){const o=S.offer;if(!o)return'Предложений нет';if(o.wait!==p.id)return'Ответ сейчас не за вами';
  const sum=Math.max(0,Math.round(+a.sum||0));if(sum===o.sum)return'Это та же сумма';
  const o2=Object.assign({},o,{sum,wait:o.wait===o.to?o.from:o.to});const r=dealCheck(o2);if(r)return r;
  S.offer=o2;L('↔ '+p.name+' предлагает другую сумму: '+offerText(o2))},
 offerCancel(p){const o=S.offer;if(!o)return'Предложений нет';if(o.from!==p.id&&o.to!==p.id)return'Это не ваше предложение';
  if(o.wait===p.id)return'Ответьте на предложение: принять или отказаться';S.offer=null;L(p.name+' отзывает предложение')},
 end(p){if(S.stage!=='free')return'Сначала завершите текущее действие';endTurn()},
 // заплатить всё, что в очереди, когда денег уже хватает
 settle(p){const ds=dueOf(p);if(!ds.length)return'Платить нечего';const sum=dueSum(p);
  if(p.cash<sum)return'Нужно ещё '+fmt(sum-p.cash)+': возьмите кредит, заложите или продайте что-нибудь';
  S.due=S.due.filter(x=>x.pid!==p.id);ds.forEach(x=>settle1(p,x));L('✓ '+p.name+' рассчитался по обязательным платежам')},
 // заплатить нечем даже после всего — реструктуризация, а под внешним управлением — банкротство
 restructure(p){const ds=dueOf(p);if(!ds.length)return'Платить нечего';const sum=dueSum(p);
  if(p.cash+maxRaise(p)>=sum)return'Денег можно добрать: кредит, залог, продажа уровней — реструктуризация только когда их не хватает';
  raise(p,sum-p.cash);
  if(!p.ext){restructLoans(p,sum-p.cash);S.due=S.due.filter(x=>x.pid!==p.id);ds.forEach(x=>settle1(p,x));return}
  S.due=S.due.filter(x=>x.pid!==p.id);
  for(const x of ds){if(p.cash>=x.amount)settle1(p,x);else{if(x.to>=0&&p.cash>0)mv(P(x.to),p.cash,x.cat2||'other');if(p.cash>0)mv(p,-p.cash,x.cat||'other');L('✖ '+p.name+' банкрот ('+x.why+')');break}}
  goBankrupt(p);endTurn()},
};
const doDeal=A.deal;delete A.deal;
// ================= переговоры =================
// S.offer: {id, from, to, kind, pos, sum, term, pct, strike, wait} — wait: чей ответ ждём.
// Виды — глазами того, кто предлагает (from):
const OFFER_KINDS={sell:'Продать своё',buy:'Купить чужое',rentOut:'Сдать в аренду',rentIn:'Взять в аренду',
 partSell:'Взять партнёра в долю',partBuy:'Вложиться в долю',optBuy:'Купить опцион',optSell:'Продать опцион'};
// чьё имущество в сделке: true — предлагающего, false — партнёра
const OFFER_MINE={sell:1,rentOut:1,partSell:1,optSell:1,buy:0,rentIn:0,partBuy:0,optBuy:0};
function dealArgs(o){const f=o.from,t=o.to;
 const m={sell:[f,'sale',t],buy:[f,'buy',t],rentOut:[f,'rent',t],rentIn:[t,'rent',f],partSell:[f,'part',t],partBuy:[t,'part',f],optBuy:[f,'opt',t],optSell:[t,'opt',f]}[o.kind];
 return{p:P(m[0]),a:{kind:m[1],who:m[2],pos:o.pos,sum:o.sum,term:o.term,pct:o.pct,strike:o.strike}}}
function runDeal(o){return doDeal(dealArgs(o).p,dealArgs(o).a)||''}
function talkWhy(){if(['auction','privat','over'].includes(S.stage))return'Подождите: сейчас '+(S.stage==='over'?'партия окончена':'идут торги');
 if(S.stage!=='free'&&!dueOf(act()).length)return'Сделки заключаются в фазе свободных действий — '+act().name+' ещё разыгрывает ход';return''}
// проверка на копии партии: сделка выполнима, а при долге активного игрока — приносит ему деньги
function dealCheck(o){const save=S,a0=act().cash,owes=dueOf(act()).length>0;let r,a1;
 S=JSON.parse(JSON.stringify(save));try{r=runDeal(o);a1=act().cash}finally{S=save}
 if(r)return r;if(owes&&a1<=a0)return'Пока '+act().name+' не оплатил обязательный платёж, годятся только сделки, которые приносят ему деньги';return''}
function offerText(o){const n=CELLS[o.pos]?'«'+CELLS[o.pos].n+'»':'?',v=fmt(o.sum),tm=o.term?' на '+o.term+' кв.':', бессрочно';
 return{sell:'продать '+n+' за '+v,buy:'купить '+n+' за '+v,rentOut:'сдать в аренду '+n+' за '+v+' в квартал'+tm,rentIn:'взять в аренду '+n+' за '+v+' в квартал'+tm,
  partSell:'взять партнёра в '+n+': вклад '+v+' за '+o.pct+'% выручки'+tm,partBuy:'вложить '+v+' в '+n+' за '+o.pct+'% выручки'+tm,
  optBuy:'купить опцион на '+n+': премия '+v+', выкуп за '+fmt(o.strike||CELLS[o.pos].price)+' до раунда '+o.term,
  optSell:'продать опцион на '+n+': премия '+v+', выкуп за '+fmt(o.strike||CELLS[o.pos].price)+' до раунда '+o.term}[o.kind]}
const FREE=['build','sell','mortgage','unmortgage','borrow','softloan','refi','repay','play','lot','exercise','end'];
// пока есть неоплаченный обязательный платёж — только то, что помогает его оплатить (и торги своим имуществом)
const DUE_OK=['settle','restructure','borrow','softloan','mortgage','sell','lot','pass'];
// переговоры ведут обе стороны — не только тот, чей ход
const TALK=['react','unpair','offer','offerAccept','offerReject','offerCounter','offerCancel','sanPick'];
function perform(pid,a){
 if(!S)return'Партия не начата';if(S.over)return'Партия окончена';
 const f=A[a&&a.a];if(!f)return'Неизвестное действие';
 const p=P(pid);if(!p)return'Нет такого игрока';if(p.bankrupt)return'Вы выбыли';
 if(TALK.includes(a.a)){const r=f(p,a)||'';if(!r)S.v++;return r}
 if(pid!==who())return S.stage==='auction'?'Сейчас ставит '+P(who()).name:'Сейчас ходит '+act().name;
 const owes=dueOf(p).length>0;
 if(owes&&!DUE_OK.includes(a.a))return'Сначала обязательный платёж: '+fmt(dueSum(p))+' — добрать деньги и нажать «Заплатить»';
 if(!owes&&(a.a==='settle'||a.a==='restructure'))return'Платить нечего';
 if(FREE.includes(a.a)&&S.stage!=='free'&&!owes)return'Это можно сделать после розыгрыша клетки';
 const r=f(p,a)||'';
 if(!r)S.v++;
 return r}

const Oborot={
 ENT,ENT_POS,PHASES,ECO,NEWS,CELLS,PROPS,LOGS,UTILS,GROUPS,GOLD,PNAME,c10,fmt,
 newGame, load(s){S=s;return S}, get state(){return S}, perform, who, active:()=>S?act():null,
 // расчёты для экранов — работают на загруженном состоянии
 eco, ph, phR, needCr, taxPAmt, sanObjs, sanComp, sanStart, sanAuto, sanLoss, sanWorthLoss, SAN_MIN, phaseShift, phaseInfo, devQuarter: (pid) => quarter(P(pid)), devLog: (t) => L('🛠 '+t),   /* песочница: правки редактора — в журнал */ CYCLE, nextPhase, nextAlive, reactWhy, fee, netWorth, limit, debt, canBorrow, rateOf, afford, canBuild, buildWhy, costOf, buildCost, reserveBlock,
 lockedByHolding, holderOf, levels, entCnt, owns, aucNext, aucStart, quarterCalc, partIncome, repayCost, PREMIUM_AT, PREMIUM,
 CAT, GROUP_OF, dueOf, dueSum, maxRaise, rate, OFFER_KINDS, OFFER_MINE, offerText, NEWS_DECK,
};
if(typeof module!=='undefined'&&module.exports)module.exports=Oborot;else root.Oborot=Oborot;
})(this);
