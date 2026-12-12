// ============================================================
// LINE自動返信の文面・ボタンはすべてこのファイルで管理します。
// 文面を変えるときはこのファイルだけ編集すればOKです。
// 注意: 内部値（value / sheet）はDBに保存される値なので、変更しないでください。
//
// 自動で送るのは次の返信（reply）だけです:
//   友だち追加 → 挨拶＋年代ボタン → [年代タップ] シート画像＋案内＋0〜10個ボタン
//   → [個数タップ] お礼 → プレゼント動画 → 個別診断の案内（文章のみ）
//   → [「個別診断」などの返信] 「わが子の強み・伸ばし方 個別診断」カード
// それ以降は美穂先生が LINE Official Account Manager から個別に手動コメントします。
// ステップ配信・自動追客・AIによる個別コメントはありません。
// ============================================================

/**
 * チェックリスト（プレゼント）。画像は静的ファイル（公開URL + path）。DBには sheet の識別値のみ保存。
 * path: 原寸（LINE上限10MB）/ previewPath: トーク画面のプレビュー（LINE上限1MB。原寸が1MBを超えるため縮小JPEGを別に用意）
 * 元画像: 子育て相談/images/プレゼント②.png → present-1（未就学〜小学校低学年まで）
 *         子育て相談/images/プレゼント①.png → present-2（小学校中学年以上）
 */
/** 画像を差し替えたら更新する（URLを変えて、LINE側に残った古い画像のキャッシュを使わせないため） */
export const SHEET_IMAGE_VERSION = '20260930';

export const SHEETS = {
  present_1: {
    label: 'プレゼント②（未就学〜小学校低学年まで）',
    path: '/images/parent-check/present-1.png',
    previewPath: '/images/parent-check/present-1-preview.jpg',
  },
  present_2: {
    label: 'プレゼント①（小学校中学年以上）',
    path: '/images/parent-check/present-2.png',
    previewPath: '/images/parent-check/present-2-preview.jpg',
  },
};

/** 年代区分（education_stage）。sheet: その年代に送るチェックリスト */
export const STAGES = [
  { value: 'preschool', label: '幼稚園・保育園', sheet: 'present_1' },
  { value: 'elementary_lower', label: '小学校低学年', sub: '小1〜2', sheet: 'present_1' },
  { value: 'elementary_middle', label: '小学校中学年', sub: '小3〜4', sheet: 'present_2' },
  { value: 'elementary_upper', label: '小学校高学年', sub: '小5〜6', sheet: 'present_2' },
  { value: 'junior_high_plus', label: '中学生以上', sheet: 'present_2' },
];

export const CHECK_COUNT_MAX = 10;

/**
 * 旧導線（既存の挨拶メッセージで「①/②を送ってください」と案内済み）との互換。
 * 厳密な年代は分からないので、シートだけ決める。
 */
export const LEGACY_SHEET_INPUTS = {
  present_1: ['①', '1', '１'],
  present_2: ['②', '2', '２'],
};

/** テスト用ユーザーだけが使う開発用コマンド（production では無効） */
export const TEST_START_TEXT = 'テスト開始';
export const TEST_RESET_TEXT = 'テストリセット';
export const TEST_RESET_DONE =
  'テスト用に回答をリセットしました。\n「テスト開始」と送ると、友だち追加直後の挨拶から確認できます。';

/** テスト用アカウント登録（運営者のみ）。「テスト登録 <合言葉>」「テスト解除」 */
export const TEST_REGISTER_PREFIX = 'テスト登録';
export const TEST_UNREGISTER_TEXT = 'テスト解除';
export const TEST_REGISTERED =
  'テスト用アカウントとして登録しました。\n\n「テスト開始」と送ると、友だち追加直後の挨拶から新しい導線を確認できます。\n解除するときは「テスト解除」と送ってください。';
export const TEST_UNREGISTERED = 'テスト用アカウントの登録を解除しました。';

/** 友だち追加直後の挨拶（follow への reply） */
export const GREETING = `はじめまして、みほ先生です♪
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

まずは、下からお子さんの学年を選んでください👇

いただいた回答は、
みほ先生が直接確認します😊`;

export const STAGE_TITLE = 'お子さんの学年を選んでください';

/** 年代タップ後、シート画像の次に送る案内（0〜10個ボタン付き） */
export const SHEET_GUIDE = `チェックリストに回答したら、
チェックがついた個数をこのLINEに送ってください😊

みほ先生が直接確認し、2日以内にメッセージをお送りします。

さらに、回答してくださった方には、

🎥 特別動画「伸びる子」の親は、ここを見ている

をプレゼントします✨

ぜひ、チェックの個数を送ってくださいね🌱`;

/** 個数タップ後のお礼（初回） */
export const CHECK_THANKS = `チェックありがとうございます😊

みほ先生が直接確認し、2日以内に個別にメッセージをお送りします。少しお待ちくださいね。`;

/** お礼の続き（動画を送るときだけ付ける） */
export const CHECK_GIFT_LINE = `お礼に、特別動画「伸びる子」の親は、ここを見ている をプレゼントします🎁
約7分です。ぜひご覧ください👇`;

/** 動画の次に送る、個別診断の案内（ここではカードを出さない） */
export const CONSULT_OFFER = `動画を見て「一度みほ先生と直接話してみたい」と思った方には、個別診断（30分 1,000円）もあります。

ご希望の方は、このLINEに「個別診断」と送ってください😊`;

/** 「個別診断」などの返信に、カードの前に添える */
export const CONSULT_REPLY = `ご連絡ありがとうございます。
以下のリンクから2日以内に決済してください。`;

/**
 * 個数を送ってくれた人へのプレゼント動画（静的ファイル）。LINE の上限は動画200MB・プレビュー画像1MB。
 * 元動画: 子育て相談/プレゼントBGMなし.mp4 を 720p に圧縮。差し替えたら version を更新する。
 */
export const GIFT_VIDEO = {
  path: '/videos/gift-kosodate.mp4',
  previewPath: '/videos/gift-kosodate-preview.jpg',
  version: '20261107',
};


/** 旧入力（①/②）から入った人に、任意で年代を聞く */
export const STAGE_SUPPLEMENT_TITLE = 'よろしければ、お子さんの学年も教えてください（任意）';
export const STAGE_SUPPLEMENT_THANKS = 'ありがとうございます😊 学年を登録しました。';

/**
 * 1,000円商品カード。遷移先は環境変数 PARENT_DIAGNOSIS_URL（クリック計測URL経由）。
 * 受けた後に何が分かるかを示す。
 */
export const ANALYSIS = {
  name: 'わが子の強み・伸ばし方 個別診断',
  priceLabel: '30分 1,000円',
  lead: '今のお子さんについてお話を伺いながら、',
  points: [
    '今どんな力が伸びているか',
    'お子さんの強み・得意',
    '次に何を伸ばすとよいか',
    '今やること／まだ急がなくていいこと',
    'お子さんに合った親の関わり方',
    '今後6〜12か月の方向性',
  ],
  tail: 'を一緒に整理します。',
  buttonLabel: '個別診断を申し込む',
  /** ボタンの下に出す案内（誰が申し込んだかを公式LINE上で把握するため） */
  afterPayNote: 'お支払いが完了したら、このLINEで「申し込みました」とお送りください😊',
  /** その下に出す、申込後の流れ（個別診断はZoom。美穂先生が日程を調整してリンクを送る） */
  afterPayNext: '確認後、候補日程を送らせていただきます。',
};

/** 新しい導線の人に出すカード（レポートの中身に合わせた書き方）。名前・価格・ボタン・注記は ANALYSIS と同じ */
const ANALYSIS_BASE = ANALYSIS;
export const ANALYSIS_V2 = {
  ...ANALYSIS,
  lead: '今のお悩みをじっくりお聞きしながら、',
  points: ['お子さんのタイプと強み', 'いまの関わり方の見立て', '今日からできる3つの関わり方（声かけ例つき）'],
  tail: 'を一緒に整理します。面談のあとは、内容をまとめたレポートもお届けします。',
};

/** 個数を送ってくれた新しい導線の人に、動画のあとで見せる個別診断レポートの見本 */
export const REPORT_SAMPLE = {
  path: '/images/report/sample-teaser.png',
  previewPath: '/images/report/sample-teaser-preview.jpg',
  version: '20261206',
};
/** 新しい導線の個別診断の案内（見本画像の直後に送る） */
export const CONSULT_OFFER_V2 = `☝️個別診断を受けると、こんなレポートが届きます（見本）

みほ先生と30分、今のお悩みをじっくりお話しできます（30分 1,000円）。
面談のあとは、わが家に合った「3つの関わり方」を声かけ例つきでまとめたレポートもお届けします。

ご希望の方は、このLINEに「個別診断」と送ってください😊`;

/**
 * 相手からこの文言（の書き出し）が送られたら「個別分析に申込済み」として記録する（自動返信はしない）。
 * 空白・句読点・！などは無視して比較。
 */
export const ANALYSIS_APPLIED_TEXTS = [
  '申し込みました', '申込みました', '申込ました', '申し込みしました', '申込しました',
  '申し込み完了', '申込完了', '申し込み終わりました', '支払いました', 'お支払いしました', 'お支払い完了',
];

export function isAnalysisAppliedText(text) {
  const t = String(text || '').replace(/[\s　！!。．.、,♪〜～ー]/g, '');
  if (ANALYSIS_APPLIED_TEXTS.some((k) => t.startsWith(k))) return true;
  // 「先ほど申し込みました」「お申し込みさせていただきました」など、文の途中にある報告も拾う。
  // 長文・質問・まだの連絡・無料講座や園・塾などの話は除く（申込済みと誤って記録しないため）
  if (t.length > 80 || /講座|セミナー|ウェビナー|塾|学校|園|習い事|[?？]|ましたか|たら|まだ|できません|できない|でしょうか/.test(t)) return false;
  return APPLIED_ANYWHERE.test(t);
}
const APPLIED_ANYWHERE = /(申し?込み?|申し?込みを?|決済|お?支払い?を?)(が|を|も)?(完了)?(しました|ました|いたしました|致しました|させていただきました|させて頂きました|済みました|済ませました|終わりました|完了です|済みです)/;

/** 個別レッスン・個別相談などに触れているメッセージか（通知にレポート記入画面のリンクを付ける目安） */
export function mentionsLesson(text) {
  return /個別(レッスン|相談|診断|分析|面談)|面談/.test(String(text || '').normalize('NFKC'));
}

// ------------------------------------------------------------
// ラベル・判定（通常は編集不要）
// ------------------------------------------------------------

export function stageByValue(value) {
  return STAGES.find((s) => s.value === value) || null;
}

export function stageLabel(value) {
  const s = stageByValue(value);
  return s ? (s.sub ? `${s.label}（${s.sub}）` : s.label) : value || '';
}

/** 旧入力テキスト → sheet（該当しなければ null） */
export function legacySheetFor(text) {
  for (const [sheet, inputs] of Object.entries(LEGACY_SHEET_INPUTS)) {
    if (inputs.includes(text)) return sheet;
  }
  return null;
}

// ------------------------------------------------------------
// LINEメッセージオブジェクトの組み立て（通常は編集不要）
// ------------------------------------------------------------

// 相手が押すボタンは、すべて message アクション（相手から本物のメッセージが送られる）にする。
// postback だと公式アカウントのチャットにルームができず、相手の操作が美穂先生から見えないため。
// 送られた文言は parseButtonText() で読み取る。過去に送った postback ボタンも webhook で引き続き処理する。

/**
 * 年代ボタン（Flex）。押すと「【学年】小学校低学年」が送られる。
 * supplement: 旧入力の人に任意で年代だけ聞く場合（シートは再送しない）
 */
export const STAGE_TEXT_PREFIX = '【学年】';
export const WEBINAR_SESSION_TEXT_PREFIX = '【無料講座 希望日時】';
export const WEBINAR_CHANGE_TEXT = '日程を変更する';

export function stageMessage({ supplement = false } = {}) {
  const title = supplement ? STAGE_SUPPLEMENT_TITLE : STAGE_TITLE;
  return {
    type: 'flex',
    altText: title,
    contents: {
      type: 'bubble',
      body: {
        type: 'box',
        layout: 'vertical',
        spacing: 'md',
        contents: [
          { type: 'text', text: title, weight: 'bold', size: 'md', wrap: true },
          ...STAGES.map((s) => ({
            type: 'box',
            layout: 'horizontal',
            paddingAll: '12px',
            cornerRadius: '8px',
            borderWidth: '1px',
            borderColor: '#D5CFC4',
            backgroundColor: '#FAF7F2',
            action: { type: 'message', label: s.label, text: `${STAGE_TEXT_PREFIX}${s.label}` },
            contents: [
              { type: 'text', text: s.label, size: 'md', weight: 'bold', color: '#333333', flex: 0 },
              ...(s.sub ? [{ type: 'text', text: `（${s.sub}）`, size: 'sm', color: '#777777', gravity: 'center' }] : []),
            ],
          })),
        ],
      },
    },
  };
}

/** 挨拶＋年代ボタン */
export function greetingMessages(extra = [], { text = GREETING } = {}) {
  return [{ type: 'text', text }, stageMessage(), ...extra];
}

/**
 * 0〜10個のクイックリプライ。押すと相手から本物のメッセージ「【チェック数】n個」が送られる
 * （postback だと公式アカウントのチャットにルームができず、美穂先生が返信できないため）。
 */
export function checkCountQuickReply() {
  return {
    items: Array.from({ length: CHECK_COUNT_MAX + 1 }, (_, n) => ({
      type: 'action',
      action: { type: 'message', label: `${n}個`, text: `【チェック数】${n}個` },
    })),
  };
}

/**
 * チェック数のメッセージを読み取る。該当なしは null。
 *   strict: ボタンの「【チェック数】n個」
 *   loose:  手入力の「n個」「nこ」「n個でした」（全角数字可）
 *   bare:   数字だけの「n」（他の番号の返事と区別できないので、未回答の人だけ個数として扱う）
 */
export function parseCheckCountText(text) {
  const t = text.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/\s/g, '');
  const valid = (n) => Number(n) <= CHECK_COUNT_MAX;
  let m = t.match(/^【チェック数】(\d{1,2})個$/);
  if (m && valid(m[1])) return { value: m[1], strict: true };
  m = t.match(/^(\d{1,2})(?:個|こ|コ|つ)(?:でした|です)?[。!！]?$/);
  if (m && valid(m[1])) return { value: m[1], strict: false };
  m = t.match(/^(\d{1,2})[。!！]?$/);
  if (m && valid(m[1])) return { value: m[1], strict: false, bare: true };
  return null;
}

/** チェックリスト画像＋案内＋0〜10個ボタン。baseUrl が無ければ画像は付けない。 */
export function sheetMessages(sheet, { baseUrl, guide = SHEET_GUIDE } = {}) {
  const messages = [];
  if (baseUrl) {
    messages.push({
      type: 'image',
      originalContentUrl: `${baseUrl}${SHEETS[sheet].path}?v=${SHEET_IMAGE_VERSION}`,
      previewImageUrl: `${baseUrl}${SHEETS[sheet].previewPath}?v=${SHEET_IMAGE_VERSION}`,
    });
  }
  messages.push({ type: 'text', text: guide, quickReply: checkCountQuickReply() });
  return messages;
}

/** 「わが子の強み・伸ばし方 個別診断」カード */
export function analysisCard(ctaUrl, { v2 = false } = {}) {
  const ANALYSIS = v2 ? ANALYSIS_V2 : ANALYSIS_BASE;
  return {
    type: 'flex',
    altText: `${ANALYSIS.name}（${ANALYSIS.priceLabel}）`,
    contents: {
      type: 'bubble',
      body: {
        type: 'box',
        layout: 'vertical',
        spacing: 'sm',
        contents: [
          { type: 'text', text: ANALYSIS.name, weight: 'bold', size: 'lg', wrap: true },
          { type: 'text', text: ANALYSIS.priceLabel, size: 'sm', color: '#666666' },
          { type: 'separator', margin: 'md' },
          { type: 'text', text: ANALYSIS.lead, size: 'sm', margin: 'md', wrap: true },
          ...ANALYSIS.points.map((p) => ({ type: 'text', text: `・${p}`, size: 'sm', wrap: true })),
          { type: 'text', text: ANALYSIS.tail, size: 'sm' },
        ],
      },
      footer: {
        type: 'box',
        layout: 'vertical',
        contents: [
          { type: 'button', style: 'primary', action: { type: 'uri', label: ANALYSIS.buttonLabel, uri: ctaUrl } },
          { type: 'text', text: ANALYSIS.afterPayNote, size: 'sm', wrap: true, color: '#c8402e', weight: 'bold', margin: 'md' },
          { type: 'text', text: ANALYSIS.afterPayNext, size: 'sm', wrap: true, color: '#555555', margin: 'sm' },
        ],
      },
    },
  };
}

/**
 * 個数回答（初回）への返信: お礼 → プレゼント動画 → 個別診断の案内（＋旧入力の人には任意で年代ボタン）。
 * baseUrl が無ければ動画は付けない（お礼の文面からも動画の案内を外す）。replyの上限は5通。
 */
export function giftVideoMessage(baseUrl) {
  return {
    type: 'video',
    originalContentUrl: `${baseUrl}${GIFT_VIDEO.path}?v=${GIFT_VIDEO.version}`,
    previewImageUrl: `${baseUrl}${GIFT_VIDEO.previewPath}?v=${GIFT_VIDEO.version}`,
  };
}

export function checkCompleteMessages({ offerConsult = false, askStage = false, baseUrl, showSample = false } = {}) {
  const messages = [{ type: 'text', text: baseUrl ? `${CHECK_THANKS}\n\n${CHECK_GIFT_LINE}` : CHECK_THANKS }];
  if (baseUrl) messages.push(giftVideoMessage(baseUrl));
  const sample = offerConsult && showSample && baseUrl;
  if (sample) {
    // 新しい導線: お礼 → 動画 → 見本画像 → 案内（＋旧入力の人の学年ボタン）で最大5通
    messages.push({
      type: 'image',
      originalContentUrl: `${baseUrl}${REPORT_SAMPLE.path}?v=${REPORT_SAMPLE.version}`,
      previewImageUrl: `${baseUrl}${REPORT_SAMPLE.previewPath}?v=${REPORT_SAMPLE.version}`,
    });
  }
  if (offerConsult) messages.push({ type: 'text', text: sample ? CONSULT_OFFER_V2 : CONSULT_OFFER });
  if (askStage) messages.push(stageMessage({ supplement: true }));
  return messages;
}

// ============================================================
// 無料講座（Zoom）の申込・リマインド
// 告知は LINE Official Account Manager から人が配信し、そのボタンで相手から
// 「無料講座に申し込む」と送られてきたら、以下の自動返信が始まる。
// Zoom の URL・ID・パスコードはコードに書かず、環境変数（WEBINAR_ZOOM_*）から読む。
// ============================================================

/** 2026年10月の回（日時を選ぶ形。4回） */
export const WEBINAR_202610 = {
  key: 'jisoryoku_jiatama_202610',
  title: 'お子さんの「自走力」と「地頭」をきたえる',
  subtitle: 'わが子3人東大進学の塾長があかす、家庭での関わり方',
  /** start/end は日本時間。label はボタン・メッセージに出す表記 */
  sessions: [
    { id: '1020_am', label: '10/20（火）10:15〜', start: '2026-10-20T10:15:00+09:00', end: '2026-10-20T11:15:00+09:00',
      note: '※開始時刻を10:00から10:15に変更しました（15分遅れてのスタートです）。ご注意ください🙏' },
    { id: '1020_pm', label: '10/20（火）21:00〜22:00', start: '2026-10-20T21:00:00+09:00', end: '2026-10-20T22:00:00+09:00' },
    { id: '1021_am', label: '10/21（水）10:00〜11:00', start: '2026-10-21T10:00:00+09:00', end: '2026-10-21T11:00:00+09:00' },
    { id: '1021_pm', label: '10/21（水）21:00〜22:00', start: '2026-10-21T21:00:00+09:00', end: '2026-10-21T22:00:00+09:00' },
  ],
  /** このテキストが相手から送られたら申込開始（告知メッセージのボタンに設定する文言は1行目） */
  startKeywords: ['無料講座に申し込む', '無料講座に申込む', '申込', '申し込む', '申し込み'],
  /** この期間に新しく友だち追加した人には、挨拶と一緒に講座の案内を送る */
  newFriendWindow: { from: '2026-10-19T14:01:00+09:00', until: '2026-10-21T21:00:00+09:00' },
};

/**
 * 2026年12月の回（1回だけ）。consent: 画像の押し間違いがあるので、申込の前に
 * キャンセルポリシーを見せ、「同意して申し込む」を押した人だけ申込完了にする。
 */
export const WEBINAR_202612 = {
  key: 'jisoryoku_jiatama_202612',
  title: 'お子さんの「自走力」と「地頭」をきたえる',
  subtitle: 'わが子3人東大進学の塾長があかす、家庭での関わり方',
  consent: true,
  sessions: [
    { id: '1204_am', label: '12/4（金）9:30〜10:30', start: '2026-12-04T09:30:00+09:00', end: '2026-12-04T10:30:00+09:00' },
  ],
  startKeywords: ['無料講座に申し込む', '無料講座に申込む', '無料講座', '申込', '申し込む', '申し込み'],
  /** 一斉配信（11/29 22時）〜12/2 の新しい友だちに、挨拶と一緒に案内（12/3 は人が再度案内する） */
  newFriendWindow: { from: '2026-11-29T22:00:00+09:00', until: '2026-12-03T00:00:00+09:00' },
};

/** いま受付中の講座。テストでは setWebinarForTest で差し替える */
export let WEBINAR = WEBINAR_202612;
export function setWebinarForTest(w) {
  WEBINAR = w || WEBINAR_202612;
}

export const WEBINAR_CANCEL_POLICY = `ご都合が悪くなった場合は、講座開始までに公式LINEへ「欠席します」と一言ご連絡ください。理由は書かなくて大丈夫です。
ご連絡なく欠席された場合は、次回以降の無料講座へのお申し込みをお受けできません。
急なご事情で開始前の連絡が難しかった場合は、落ち着いてからご連絡ください。`;
export const WEBINAR_AGREE_TEXT = '【無料講座】同意して申し込む';
export const WEBINAR_DECLINE_TEXT = '【無料講座】今回はやめておく';
export const WEBINAR_DECLINED = '承知しました😊\nまたのご案内をお待ちください。';
export const WEBINAR_ABSENCE_DONE = 'ご連絡ありがとうございます😊\n欠席として承りました。\n\nまたの機会にお会いできるのを楽しみにしています。';

/**
 * 期間中に新しく友だち追加した人（ブロック解除は除く）にだけ、挨拶と一緒に送る無料講座の告知。
 * 既存の友だちには公式アカウント管理画面から一斉配信済みのため、新規の人だけが対象。
 */
export function webinarNewFriendWindow() {
  return WEBINAR.newFriendWindow;
}

function jstDate(d) {
  return new Date(d.getTime() + 9 * 3_600_000).toISOString().slice(0, 10);
}

/** sessions は受付中の回。now の日付で「明日開催/本日開催」を切り替える */
export function webinarNewFriendMessages(sessions, now) {
  if (WEBINAR.consent) return webinarConsentNewFriendMessages(sessions);
  const first = sessions[0].start.slice(0, 10);
  const last = WEBINAR.sessions[WEBINAR.sessions.length - 1].start.slice(0, 10);
  const today = jstDate(now);
  const head = today < first ? '【明日開催・まだ間に合います】'
    : today === last ? '【本日最終日・まだ間に合います】'
      : '【本日開催・まだ間に合います】';
  const text = `${head}
「勉強しなさい」が逆効果になる子がいます。

子どもには4つの個性タイプがあり、響く言葉はまったく違います。

東大に進んだ3人の子育てで私が「絶対にやらなかったこと」を、LINE登録者限定の無料講座でお話しします。

${sessions.map((s) => `📅 ${s.label}`).join('\n')}
（各60分・Zoom）

👉このトークに「申し込む」と送るだけ
当日の申し込みもOKです🙆‍♀️`;
  return [{ type: 'text', text }];
}

function webinarHeader() {
  return `【無料講座】\n${WEBINAR.title}\n〜${WEBINAR.subtitle}〜`;
}

/**
 * 次回の無料講座（申込の受付を始める前）。from〜until の間に「無料講座」などと送られてきたら、
 * 受付中の回がなければ「このあとご案内します」と返す（申込はまだ保存しない）。
 * WEBINAR に受付中の回があれば、ふつうの申込の流れになる（こちらは使われない）。
 */
export const WEBINAR_NEXT = {
  label: '12/4（金）朝9:30〜',
  from: '2026-11-26T00:00:00+09:00',
  until: '2026-12-04T10:30:00+09:00',
};

export const WEBINAR_PENDING_REPLY = `メッセージありがとうございます😊
${WEBINAR_NEXT.label}の無料講座ですね。

お申し込みのご案内を、このあとこのLINEでお送りします。
少々お待ちください🙏`;

export const WEBINAR_CLOSED = 'ありがとうございます😊\nこちらの無料講座の受付は終了しました。またのご案内をお待ちください。';

export function webinarSession(id) {
  return WEBINAR.sessions.find((s) => s.id === id) || null;
}

/** Zoom 参加情報のテキスト。URL 未設定なら null */
export function zoomText(zoom) {
  if (!zoom?.url) return null;
  return [
    '▼参加用Zoom',
    zoom.url,
    zoom.meetingId ? `ミーティングID: ${zoom.meetingId}` : null,
    zoom.passcode ? `パスコード: ${zoom.passcode}` : null,
  ].filter(Boolean).join('\n');
}

/** 日時選択ボタン（Flex）。sessions は受付中の回だけを渡す */
export function webinarSessionMessage(sessions, { changing = false } = {}) {
  const title = changing ? '変更後のご希望日時を選んでください👇' : 'ご希望の日時を選んでください👇';
  return {
    type: 'flex',
    altText: title,
    contents: {
      type: 'bubble',
      body: {
        type: 'box',
        layout: 'vertical',
        spacing: 'md',
        contents: [
          { type: 'text', text: WEBINAR.title, weight: 'bold', size: 'md', wrap: true },
          { type: 'text', text: title, size: 'sm', color: '#666666', wrap: true },
          ...sessions.map((s) => ({
            type: 'box',
            layout: 'vertical',
            paddingAll: '12px',
            cornerRadius: '8px',
            borderWidth: '1px',
            borderColor: '#D5CFC4',
            backgroundColor: '#FAF7F2',
            action: { type: 'message', label: s.label.slice(0, 20), text: `${WEBINAR_SESSION_TEXT_PREFIX}${s.label}` },
            contents: [{ type: 'text', text: s.label, size: 'md', weight: 'bold', color: '#333333' }],
          })),
        ],
      },
    },
  };
}

/** 申込の入口: ご案内＋日時ボタン */
export function webinarStartMessages(sessions) {
  return [
    {
      type: 'text',
      text: `${webinarHeader()}\n\nお申し込みありがとうございます😊\n\n顔出しなし・ミュートでのご参加もOKです。\nもちろん、ご質問やご感想をいただけるととても嬉しいです。`,
    },
    webinarSessionMessage(sessions),
  ];
}

/** 新しい友だちへの案内（consent の講座）。一斉配信の文章に合わせる */
function webinarConsentNewFriendMessages(sessions) {
  const s = sessions[0];
  const text = `【参加無料】${s.label.replace(/〜.*$/, '')}〜 オンライン講座のご案内😊

「早くしなさい」と言わなくても、
自分から動ける子に育てたい。
そんな方に向けて、
わが子3人が東大に進んだ私が
家庭での関わり方をお話しします。

📅 ${s.label}
💻 Zoom（顔出しなし・ミュートOK）
👶 幼稚園〜小学生のお子さんの保護者の方へ

参加をご希望の方は、下のボタンからお申し込みください👇`;
  return [{ type: 'text', text }, webinarConsentMessage(s)];
}

/** Zoomの名前をLINEの名前に合わせてもらう一文（出欠の確認のため。consent の講座のみ） */
export function zoomNameLine(displayName) {
  if (!WEBINAR.consent) return '';
  return `\n\n※当日はお名前でお呼びできるよう、Zoomのお名前を「名字（LINEの表示名）」にしていただけると助かります。\n例：山田（${displayName || 'LINEの表示名'}）`;
}

/** 申込の確認＋キャンセルポリシー（consent の講座）。同意ボタンで申込完了 */
export function webinarConsentMessage(session) {
  return {
    type: 'flex',
    altText: `【無料講座】${session.label}のお申し込み`,
    contents: {
      type: 'bubble',
      body: {
        type: 'box',
        layout: 'vertical',
        spacing: 'md',
        contents: [
          { type: 'text', text: '【無料講座】', size: 'sm', color: '#C45F4C', weight: 'bold' },
          { type: 'text', text: WEBINAR.title, weight: 'bold', size: 'md', wrap: true },
          { type: 'text', text: `📅 ${session.label}\n💻 Zoom（顔出しなし・ミュートでの参加もOK）`, size: 'sm', wrap: true, color: '#333333' },
          { type: 'separator' },
          { type: 'text', text: '▼ キャンセルについて', size: 'sm', weight: 'bold', color: '#333333' },
          { type: 'text', text: WEBINAR_CANCEL_POLICY, size: 'xs', wrap: true, color: '#555555' },
          { type: 'text', text: 'よろしければ、下のボタンでお申し込みください👇', size: 'sm', wrap: true, color: '#333333' },
        ],
      },
      footer: {
        type: 'box',
        layout: 'vertical',
        spacing: 'sm',
        contents: [
          { type: 'button', style: 'primary', color: '#E07A62', action: { type: 'message', label: '同意して申し込む', text: WEBINAR_AGREE_TEXT } },
          { type: 'button', style: 'link', action: { type: 'message', label: '今回はやめておく', text: WEBINAR_DECLINE_TEXT } },
        ],
      },
    },
  };
}

/** すでに申込済みの人がもう一度申込しようとしたとき */
export function webinarAlreadyRegisteredText(session) {
  return `すでにお申し込みいただいています😊\n\n${webinarHeader()}\n\n【日時】${session.label}\n\nご都合が悪くなった場合は「欠席します」とだけ送ってください。`;
}

/**
 * 申込完了（日程変更後も同じ）。
 * zoom を渡した場合（前日リマインドの時刻を過ぎてからの申込）は Zoom 情報も入れる。
 */
export function webinarCompleteMessages(session, { changed = false, zoom = null, morningStillComing = true, displayName = null } = {}) {
  const head = changed ? '日程を変更しました😊' : 'お申し込みが完了しました😊';
  const zoomBlock = zoomText(zoom);
  const tail = zoomBlock
    ? `${zoomBlock}\n\nお時間になりましたら、上のリンクからご参加ください。${morningStillComing ? '\n当日の朝にもあらためてお送りします。' : ''}`
    : '開催が近づきましたら、前日の20時ごろと当日の朝に、このLINEで参加用のZoomリンクをお送りします。';
  const text = `${head}\n\n${webinarHeader()}\n\n【日時】${session.label}\n【参加方法】Zoom（オンライン）\n\n顔出しなし・ミュートでのご参加もOKです。\nご質問やご感想もお気軽にどうぞ😊\n\n${tail}`;
  if (WEBINAR.consent) {
    return [{ type: 'text', text: `${text}${zoomNameLine(displayName)}\n\nご都合が悪くなった場合は、開始までに「欠席します」とだけ送ってください。` }];
  }
  return [
    { type: 'text', text },
    {
      type: 'flex',
      altText: '日程を変更する',
      contents: {
        type: 'bubble',
        size: 'kilo',
        body: {
          type: 'box',
          layout: 'vertical',
          contents: [
            { type: 'text', text: 'ご都合が変わった場合は、こちらから日程を変更できます。', size: 'sm', wrap: true, color: '#555555' },
          ],
        },
        footer: {
          type: 'box',
          layout: 'vertical',
          contents: [
            {
              type: 'button',
              style: 'secondary',
              action: { type: 'message', label: WEBINAR_CHANGE_TEXT, text: WEBINAR_CHANGE_TEXT },
            },
          ],
        },
      },
    },
  ];
}

/** リマインド。kind: day_before（前日20時台）/ morning（当日朝）/ hour_before（1時間前） */
export function webinarReminderMessages(kind, session, zoom, { displayName = null } = {}) {
  const lead = {
    day_before: `明日は無料講座の日です😊\n\n${webinarHeader()}\n\n【日時】${session.label}`,
    morning: `本日、無料講座を開催します😊\n\n${webinarHeader()}\n\n【日時】本日 ${session.label.replace(/^.*）/, '')}`,
    hour_before: `まもなく（1時間後）無料講座が始まります😊\n\n【日時】${session.label}`,
  }[kind];
  const after = {
    day_before: '顔出しなし・ミュートでもOKです。お気軽にご参加ください。\n当日の朝にもあらためてお送りします。',
    morning: '顔出しなし・ミュートでもOKです。お時間になりましたら、上のリンクからご参加ください。',
    hour_before: 'お時間になりましたら、上のリンクからご参加ください。',
  }[kind];
  const note = session.note ? `\n${session.note}` : '';
  return [{ type: 'text', text: `${lead}${note}\n\n${zoomText(zoom)}\n\n${after}${zoomNameLine(displayName)}` }];
}

/**
 * ボタンから送られた文言を読み取る（前後の空白は無視）。該当なしは null。
 *   { action: 'stage', value } / { action: 'webinar_session', value } / { action: 'webinar_change' }
 * チェック数は parseCheckCountText()。
 */
export function parseButtonText(text) {
  const t = String(text || '').trim();
  if (t.startsWith(STAGE_TEXT_PREFIX)) {
    const label = t.slice(STAGE_TEXT_PREFIX.length).trim();
    const s = STAGES.find((x) => x.label === label || `${x.label}（${x.sub}）` === label);
    return s ? { action: 'stage', value: s.value } : null;
  }
  if (t.startsWith(WEBINAR_SESSION_TEXT_PREFIX)) {
    const label = t.slice(WEBINAR_SESSION_TEXT_PREFIX.length).trim();
    const s = WEBINAR.sessions.find((x) => x.label === label);
    return s ? { action: 'webinar_session', value: s.id } : null;
  }
  if (t === WEBINAR_CHANGE_TEXT) return { action: 'webinar_change' };
  if (t === WEBINAR_AGREE_TEXT) return { action: 'webinar_agree' };
  if (t === WEBINAR_DECLINE_TEXT) return { action: 'webinar_decline' };
  return null;
}
