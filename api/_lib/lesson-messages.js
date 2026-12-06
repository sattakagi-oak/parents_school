// 個別レッスン（旧・個別診断。30分 1,000円）の導線で使う文面。
// 文面の元: docs/lesson-auto-reply.md
//
//   [個数タップ] お礼＋プレゼント動画（すぐ）
//   → 約4分後: 個数に合わせたメッセージ＋「① 個別レッスンを受ける ② 今回は受けない」
//   → ①: 個別レッスンのカード（申込ボタン）＋レポートの見本 / ②: 承知しました
//   「個別レッスン」と送られたら、いつでもカードを返す

import { REPORT_SAMPLE, ANALYSIS, stageByValue } from './messages.js';

/** 友だち追加直後の挨拶（個別レッスンの導線） */
export const GREETING_LESSON = `はじめまして、みほ先生です♪
友だち追加、ありがとうございます😊

さっそくですが、
プレゼントをお受け取りください🎁

＼わが子をみずから伸びる子にする／
「親の習慣」チェックリスト

10個の項目をチェックするだけで、

・今できていること
・これから意識すると、さらに伸ばせること
・親として大切にしたい関わり方

を振り返ることができます。

お子さんの年代に合わせたチェックリストをお送りします。

まずは、下からお子さんの学年を選んでください👇`;

/** シート画像の次に送る案内（個別レッスンの導線） */
export const SHEET_GUIDE_LESSON = `チェックリストに回答したら、
チェックがついた個数をこのLINEに送ってください😊

回答してくださった方には、

🎥 特別動画「伸びる子」の親は、ここを見ている

をプレゼントします✨

さらに、チェックの個数に合わせたメッセージもお届けします。

ぜひ、チェックの個数を送ってくださいね🌱`;

/** 個数タップ直後のお礼（このあと動画） */
export const CHECK_THANKS_LESSON = `チェックありがとうございます😊

チェックの結果に合わせたメッセージを、このあと個別にお送りします。
少々お待ちくださいね。

お礼に、特別動画「伸びる子」の親は、ここを見ている をプレゼントします🎁
約7分です。ぜひご覧ください👇`;

export const LESSON_CHOICE_YES = '① 個別レッスンを受ける';
export const LESSON_CHOICE_NO = '② 今回は受けない';

const OFFER_TAIL = `【個別レッスンとは】
みほ先生とZoomで30分（1,000円）。
今のお悩みやお子さんの様子を伺いながら、

・お子さんのタイプと強み
・今の関わり方で、続けたいところ・変えたいところ
・今日からできる3つの関わり方（声かけ例つき）

を一緒に整理します。

✨あなたのお子さんにぴったりの「伸びる関わり方」を、具体的にお伝えします。
レッスンのあとは、内容をまとめたレポートもお届けします📝

「うちの子の場合は？」を知りたい方は👇

${LESSON_CHOICE_YES}
${LESSON_CHOICE_NO}

①か②の番号でお知らせください😊`;

// 学年 × 個数（0〜3 / 4〜7 / 8〜10）。none = 学年の回答がない人（昔の①②で受け取った人）
const BODIES = {
  preschool: [
    `「先回り」が少なく、
お子さんに任せられている方です✨

この時期は、
着替えやお片付けを「自分でできた！」
という経験が、自信の土台になります。

ここからは、
任せたあとの「声のかけ方」ひとつで、
「自分でやる！」がもっと増えていきます。`,
    `少し「先回り」のクセがあるかもしれません。

朝の「早くしなさい」や、
着替え・工作で困っているときに
つい手を出してしまう…
この時期のお母さんには、とても多いことです。

でも、
ただ手を離せばいいわけではありません。

お子さんの年齢や性格によって
【任せるところ・関わるところ】は違います。`,
    `たくさんチェックがついたのは、
それだけ毎日、お子さんのために
一生懸命動いている証拠です😊

ただ、先回りが続くと、
お子さんが「自分でやってみる」チャンスが
少しずつ減ってしまうことも。

全部を一度に変えなくて大丈夫です。
「どこから任せるか」を決めるだけで、
朝の様子が変わっていきます。`,
  ],
  elementary_lower: [
    `「先回り」が少なく、
お子さんに任せられている方です✨

小学校に入ると、
宿題や翌日の準備など
「自分でやること」が一気に増えます。

今のうちに任せる経験を重ねているのは、
とても大きな力になります。
ここからは、任せたあとの声かけで
さらに伸ばしていけます。`,
    `少し「先回り」のクセがあるかもしれません。

宿題を始める時間を決めたり、
翌日の持ち物を確認したり…
低学年のうちは、
つい親がやってしまいがちですよね。

でも、
ただ手を離せばいいわけではありません。

お子さんの年齢や性格によって
【任せるところ・関わるところ】は違います。`,
    `たくさんチェックがついたのは、
それだけ毎日、お子さんのために
一生懸命動いている証拠です😊

ただ、低学年のうちに先回りが続くと、
「言われるまでやらない」が
習慣になってしまうことも。

全部を一度に変えなくて大丈夫です。
まずはひとつ、
お子さんに任せることを決めるところから始めましょう。`,
  ],
  elementary_middle: [
    `「管理しすぎ」が少なく、
お子さんの考えを大切にできている方です✨

中学年は、
勉強の量も内容もぐっと増える時期。
ここで「自分で決めて、自分でやる」経験を
積めているのは、大きな強みです。

ここからは、
つまずいたときの関わり方で
さらに伸ばしていけます。`,
    `少し「管理しすぎ」のクセがあるかもしれません。

宿題の時間や順番を決めたり、
忘れ物を毎回チェックしたり…
勉強が難しくなる中学年は、
つい手も口も出したくなりますよね。

でも、
ただ手を離せばいいわけではありません。

お子さんの年齢や性格によって
【任せるところ・関わるところ】は違います。`,
    `たくさんチェックがついたのは、
それだけお子さんの勉強や生活を
しっかり支えてきた証拠です😊

ただ、管理が続くと、
お子さんが「自分で考える」前に
親の答えを待つようになってしまうことも。

全部を一度に変えなくて大丈夫です。
「ここは任せる」をひとつ決めるだけで、
少しずつ変わっていきます。`,
  ],
  elementary_upper: [
    `「管理しすぎ」が少なく、
お子さんの考えを大切にできている方です✨

高学年は、
「自分で決めたい」気持ちが強くなる時期。
その気持ちを尊重できているのは、
とても素晴らしいことです。

ここからは、
失敗したときの関わり方で
さらに伸ばしていけます。`,
    `少し「管理しすぎ」のクセがあるかもしれません。

テストの点数が気になったり、
スマホ・ゲームのルールを親が決めたり…
高学年になると、
心配なことが増えますよね。

でも、
ただ手を離せばいいわけではありません。

お子さんの年齢や性格によって
【任せるところ・関わるところ】は違います。`,
    `たくさんチェックがついたのは、
それだけお子さんの将来を
真剣に考えてきた証拠です😊

ただ、高学年で管理が続くと、
「自分で決めたい」気持ちとぶつかって、
親子のやりとりが難しくなることも。

全部を一度に変えなくて大丈夫です。
まずはひとつ、
お子さん自身に決めてもらうことを作りましょう。`,
  ],
  junior_high_plus: [
    `「管理しすぎ」が少なく、
お子さんの考えを大切にできている方です✨

中学生になると、
勉強も進路も「自分で決める」場面が
どんどん増えていきます。

今の関わり方は、
その大切な土台になっています。
ここからは、相談されたときの関わり方で
さらに伸ばしていけます。`,
    `少し「管理しすぎ」のクセがあるかもしれません。

失敗のあとにすぐ改善策を伝えたり、
進路の話で親の考えが先に出たり…
大事な時期だからこそ、
つい口を出したくなりますよね。

でも、
ただ手を離せばいいわけではありません。

お子さんの年齢や性格によって
【任せるところ・関わるところ】は違います。`,
    `たくさんチェックがついたのは、
それだけお子さんの将来を
真剣に考えてきた証拠です😊

ただ、中学生で管理が続くと、
「どうせ親が決める」と、
自分で考えることをやめてしまうことも。

全部を一度に変えなくて大丈夫です。
今からでも、関わり方は変えられます。`,
  ],
  none: [
    `「先回り」や「管理しすぎ」が少なく、
お子さんに任せられている方です✨

ここからは、
任せたあとの声のかけ方ひとつで、
「自分でやる！」がもっと増えていきます。`,
    `少し「先回り」のクセがあるかもしれません。

でも、
ただ手を離せばいいわけではありません。

お子さんの年齢や性格によって
【任せるところ・関わるところ】は違います。`,
    `たくさんチェックがついたのは、
それだけ毎日、お子さんのために
一生懸命動いている証拠です😊

全部を一度に変えなくて大丈夫です。
「どこから任せるか」を決めるだけで、
少しずつ変わっていきます。`,
  ],
};

export function countRange(count) {
  if (count <= 3) return 0;
  if (count <= 7) return 1;
  return 2;
}

/** 約4分後に送る、個数に合わせたメッセージ本文 */
export function lessonOfferText(stage, count) {
  const key = stageByValue(stage) && BODIES[stage] ? stage : 'none';
  const body = BODIES[key][countRange(count)];
  return `ありがとうございます！
チェックは【${count}個】でしたね。

${body}

${OFFER_TAIL}`;
}

/** 個数に合わせたメッセージ（①②ボタン付き） */
export function lessonOfferMessage(stage, count) {
  return {
    type: 'text',
    text: lessonOfferText(stage, count),
    quickReply: {
      items: [LESSON_CHOICE_YES, LESSON_CHOICE_NO].map((t) => ({ type: 'action', action: { type: 'message', label: t, text: t } })),
    },
  };
}

/** ①、または「個別レッスン」と届いたときに、カードの前に添える */
export const LESSON_CARD_INTRO = `ありがとうございます😊
個別レッスンのご案内です👇`;

/** ② と届いたとき */
export const LESSON_DECLINED = `承知しました😊
動画もぜひ、くり返しご覧くださいね。

「やっぱり話してみたい」と思ったときは、
いつでも「個別レッスン」と送ってください。`;

export const LESSON_SAMPLE_CAPTION = '個別レッスンを受けた後、こんなレポートが届きます（見本）👇';

/** 個別レッスンのカード。申込先・申込後の注記は個別診断と同じ */
export const LESSON = {
  name: '「自分でやる！」が増える 個別レッスン',
  priceLabel: '30分・1,000円',
  body: '「練習した？」と声をかけていたお子さんが、「今日はここまでやる！」と、自分からピアノやそろばんの練習を始める。そんな「自分から」を増やすために、わが子に合った関わり方を一緒に見つける30分です☺️',
  buttonLabel: '個別レッスンを申し込む',
  afterPayNote: ANALYSIS.afterPayNote,
  afterPayNext: ANALYSIS.afterPayNext,
};

export function lessonCard(ctaUrl) {
  return {
    type: 'flex',
    altText: `${LESSON.name}（${LESSON.priceLabel}）`,
    contents: {
      type: 'bubble',
      body: {
        type: 'box',
        layout: 'vertical',
        spacing: 'sm',
        contents: [
          { type: 'text', text: LESSON.name, weight: 'bold', size: 'lg', wrap: true },
          { type: 'text', text: LESSON.priceLabel, size: 'sm', color: '#666666' },
          { type: 'separator', margin: 'md' },
          { type: 'text', text: LESSON.body, size: 'sm', margin: 'md', wrap: true },
        ],
      },
      footer: {
        type: 'box',
        layout: 'vertical',
        contents: [
          { type: 'button', style: 'primary', action: { type: 'uri', label: LESSON.buttonLabel, uri: ctaUrl } },
          { type: 'text', text: LESSON.afterPayNote, size: 'sm', wrap: true, color: '#c8402e', weight: 'bold', margin: 'md' },
          { type: 'text', text: LESSON.afterPayNext, size: 'sm', wrap: true, color: '#555555', margin: 'sm' },
        ],
      },
    },
  };
}

/** ① / 「個別レッスン」への返信: ご案内 → カード → 見本の説明 → 見本画像。baseUrl が無ければ見本は付けない */
export function lessonCardMessages(ctaUrl, baseUrl) {
  const messages = [{ type: 'text', text: LESSON_CARD_INTRO }, lessonCard(ctaUrl)];
  if (baseUrl) {
    messages.push({ type: 'text', text: LESSON_SAMPLE_CAPTION });
    messages.push({
      type: 'image',
      originalContentUrl: `${baseUrl}${REPORT_SAMPLE.path}?v=${REPORT_SAMPLE.version}`,
      previewImageUrl: `${baseUrl}${REPORT_SAMPLE.previewPath}?v=${REPORT_SAMPLE.version}`,
    });
  }
  return messages;
}

/** 「①」「1」「① 個別レッスンを受ける」などを 'yes'、「②」「2」などを 'no' に。それ以外は null */
export function parseLessonChoice(text) {
  const t = String(text || '').normalize('NFKC').replace(/[\s。．.、,!！♪〜～ー]/g, '');
  if (/^(①|1|1番|1番です|1です|1でお願いします)$/.test(t) || t === LESSON_CHOICE_YES.normalize('NFKC').replace(/\s/g, '') || t === '個別レッスンを受ける') return 'yes';
  if (/^(②|2|2番|2番です|2です)$/.test(t) || t === LESSON_CHOICE_NO.normalize('NFKC').replace(/\s/g, '') || t === '今回は受けない') return 'no';
  return null;
}
