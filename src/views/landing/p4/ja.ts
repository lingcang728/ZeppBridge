/** 日本語版 P4 コピー。形は ../p4Copy.ts の zh と同じで、文言だけを翻訳しています。 */
import type { P4Copy } from '../p4Copy';

const pack: P4Copy = {
  chapters: [
    { id: 'motion', name: 'デザイン', title: 'ひと目で心をつかむ。', lead: 'ガラスのナビゲーション、ページに変わるカード、めくるようにたどる日々。', points: [
      { id: 'glass', title: 'ガラス', text: 'ナビゲーションバーを長押ししてゆっくりスライド。タップでも切り替えられます。指の下で縁が光を屈折させます。', scene: 'glass' },
      { id: 'morph', title: '変形', text: 'カードがページ全体に広がり、閉じると元の場所に戻ります。大切なものが前に出て、ほかは後ろに下がります。', scene: 'morph' },
      { id: 'poker', title: 'カードをめくる', text: '日ごとに行き来し、週や月をまとめて開けます。残しておきたい瞬間はアーカイブボックスへ。', scene: 'poker' },
      { id: 'theme', title: '昼と夜', text: 'ライトテーマとダークテーマ。タップひとつで画面に夜が訪れます。', scene: 'theme' },
    ] },
    { id: 'connection', name: '接続', title: 'クラウドの記録を、もう一度デスクトップへ。', lead: 'Zepp アカウントを接続し、このパソコンにデータを同期。間隔を選べば、あとは自動同期に任せられます。', points: [
      { id: 'account', title: '公式ログイン', text: 'システムブラウザーで Zepp にログインします。Google、Apple、Xiaomi、Facebook 経由で利用するアカウントにも対応します。認証状態はいつでも確認できます。', scene: 'account' },
      { id: 'sync', title: '自動同期', text: 'オフ、15 分、30 分、60 分から選べます。あなたが休んでいる間も、データは同期されます。', scene: 'sync' },
      { id: 'devices', title: '時計を自動認識', text: 'モデルを自動で判別します。間違っていたら自分で指定できます。', scene: 'devices' },
      { id: 'local', title: '保存先は自分のパソコン', text: 'Zepp から同期した健康記録はパソコンに保存され、こちらのサーバーを経由しません。AI に共有するデータは自分で選べます。', scene: 'local' },
    ] },
    { id: 'records', name: '見やすさ', title: '数十の指標を、ひと目で。', lead: 'すべての傾向を一画面で確認して、コンディションをすぐに把握。指標を開けば、全履歴を見られます。', points: [
      { id: 'overview', title: '自分好みに', text: '睡眠とワークアウトのどちらを先に表示するか、ホーム画面を並べ替えられます。全体を見て、詳細を開いてください。', scene: 'overview' },
      { id: 'normal', title: 'いつもの範囲', text: '各指標の下にある線は、ほかの人ではなく、あなた自身の通常範囲です。「?」をタップすると算出方法を確認できます。', scene: 'normal' },
      { id: 'workouts', title: '走った記録を比べる', text: '各ワークアウトを過去の近い距離の記録と比べ、心拍数、ペース、ルートを確認できます。', scene: 'workouts' },
      { id: 'gaps', title: 'データを作らない', text: '記録がなければ空欄のまま。ゼロや前回の値、推定値で補うことはありません。', scene: 'gaps' },
    ] },
    { id: 'journal', name: 'アーカイブ', title: 'すべてのワークアウトに、意味がある。', lead: '成長を示すリング、これまでの履歴、ワークアウト後の感想、作者からの手紙。このパソコンに保存されます。', points: [
      { id: 'rings', title: 'リング', text: '1 年に 1 つのリング。よくトレーニングした週ほど幅が広くなります。', scene: 'rings' },
      { id: 'journal', title: '履歴', text: '自己ベスト、レースまでのカウントダウン、メダルの一覧。シューズが走行距離の目安に達すると知らせます。', scene: 'journal' },
      { id: 'feel', title: 'ワークアウト後', text: 'セッションを評価し、痛む場所や履いていたシューズを記録できます。', scene: 'feel' },
      { id: 'import', title: '取り込みと整理', text: 'GPX、FIT、Strava の書き出しファイルを取り込めます。複数の記録を選んで、種類を変更したり一度に非表示にしたりできます。', scene: 'import' },
      { id: 'letters', title: '受信箱', text: 'バージョンごとに作者から手紙が届きます。返信すると作者が読み、返事を送ります。', scene: 'letters' },
    ] },
    { id: 'ai', name: 'AI に渡す', title: '今のサブスクリプションを活用。追加料金なし。', lead: '期間を選ぶと、記録が 1 つのファイルにまとまります。使っている AI に共有し、会話を続けて、下書きを戻せます。', points: [
      { id: 'providers', title: '8 つのサービス', text: 'ChatGPT、Claude、Gemini、Kimi、DeepSeek、Doubao、Grok、Qwen。今あるアカウントと利用枠を使えます。', scene: 'ai' },
      { id: 'prompt', title: '質問は自分で決める', text: '用意された質問を編集することも、新しい質問を書くこともできます。', scene: 'prompt' },
      { id: 'events', title: '背景を伝える', text: '風邪、旅行、忙しかった週などを記録して、変化の背景を AI が理解しやすくできます。', scene: 'events' },
      { id: 'autopaste', title: '自動入力 · Windows', text: '各手順でウィンドウを確認しながら、自動で貼り付けて送信します。既定ではオフです。', scene: 'autopaste' },
    ] },
    { id: 'ai-plan', name: 'トレーニングプラン', title: 'パソコンで調整し、時計でトレーニング。', lead: '体調を AI に伝えると、1 週間のプランが作られます。貼り付けて調整し、そのまま時計に送れます。', points: [
      { id: 'receive', title: 'タップして取り込む', text: '会話から下書きへ。コピーするだけで、週ごとのプランを準備できます。', scene: 'receive' },
      { id: 'edit', title: '決めるのはあなた', text: 'ドラッグして 2 日を入れ替え、日ごとに開いて各ステップの時間と強度を調整できます。長押しすると時計に送れます。', scene: 'plan-edit' },
      { id: 'templates', title: 'テンプレートと取り込み', text: '次回も使えるようにテンプレートとして保存できます。.zwo ファイルや .fit ワークアウトも取り込めます。', scene: 'templates' },
      { id: 'easy', title: '今日は軽めに', text: '今日インターバルが予定されていて、回復状態がいつもより低いときは、タップひとつで軽いワークアウトに変更できます。内容を確認してから送信してください。', scene: 'easy' },
    ] },
  ],
  records: {
    sleep: { title: '睡眠', text: '一晩の睡眠ステージから直近 7 日間の傾向まで。開いて確認できます。' },
    workouts: { title: 'ワークアウト', text: 'セッションの詳細を確認し、過去の記録と比較できます。' },
  },
  settings: {
    title: '設定',
    lead: '大きなカードは 1 枚ずつ、小さなカードは束にして表示。アカウント、同期、表示、データ管理をすぐに調整できます。',
    summaryTitle: '詳しい項目は設定にあります。',
    summaryLead: '大切な 15 項目を、ひとつのカードデッキにまとめました。',
    items: [
      { id: 'sync', title: '自動同期', text: 'オフ、15 分、30 分、60 分から間隔を選べます。', icon: 'auto-sync' },
      { id: 'retention', title: 'このパソコンに 10 年分', text: '最大 10 年分の履歴を取得して、このパソコンに保存できます。クラウドで古いデータが表示されなくなっても、履歴はここに残ります。', icon: 'database' },
      { id: 'data', title: 'データの範囲', text: '同期できるデータと、できないデータを明確に確認できます。', icon: 'overview' },
      { id: 'mcp', title: 'MCP', text: 'Claude Code や Codex などのローカルツールからデータを直接参照できます。プランの送信には別途許可が必要です。', icon: 'structured-data' },
      { id: 'formats', title: '4 つの形式', text: 'JSON · CSV · GPX。ワークアウトページでは FIT にも対応。', icon: 'document' },
      { id: 'units', title: '単位', text: 'キロメートルとマイルを選べます。距離とペースが一緒に切り替わります。', icon: 'settings' },
      { id: 'time', title: '時刻', text: '地域の設定に合わせるか、12 時間制・24 時間制を選べます。', icon: 'auto-sync' },
      { id: 'date', title: '日付形式', text: '使い慣れた日・月・年の順に設定できます。', icon: 'document' },
      { id: 'scale', title: '画面の拡大率', text: 'ウィンドウの表示サイズを好みに合わせて調整できます。', icon: 'overview' },
      { id: 'backup', title: 'スナップショットと復元', text: 'データベースのスナップショットを保存し、必要なときに復元できます。', icon: 'database' },
      { id: 'api', title: 'ローカル API', text: '127.0.0.1 のみで待ち受けます。トークンで保護された読み取り専用 API です。', icon: 'structured-data' },
      { id: 'privacy', title: 'プライバシーとセキュリティ', text: '認証情報はシステムが保護します。トークンがログに書き込まれることはありません。', icon: 'browser-login' },
      { id: 'filename', title: 'ファイル名', text: 'AI 用に準備するファイルの名前を自分で決められます。', icon: 'document' },
      { id: 'folder', title: 'データを持ち出す', text: 'データはこのパソコン内のフォルダーにあります。記録したスコア、プラン、AI タスクを 1 つの JSON に書き出せます。', icon: 'database' },
      { id: 'language', title: '16 の言語', text: '簡体字・繁体字中国語、日本語、英語、スペイン語などに対応。いつでも切り替えられます。', icon: 'profile' },
    ],
  },
  nav: [
    { label: 'ZeppBridge を知る', links: [{ id: 'motion', label: 'デザイン' }, { id: 'connection', label: '接続' }, { id: 'records', label: '見やすさ' }, { id: 'journal', label: 'アーカイブ' }] },
    { label: 'データを活用', links: [{ id: 'ai', label: 'AI に渡す' }, { id: 'ai-plan', label: 'トレーニングプラン' }, { id: 'record-sleep', label: '睡眠とワークアウト' }] },
    { label: '自分に合わせる', links: [{ id: 'connect', label: '設定' }, { id: 'set-mcp', label: 'MCP' }, { id: 'set-api', label: 'ローカル API' }] },
  ],
  demoPrompt: '来週の水曜は時間がありません。インターバルを 1 回残して、ほかは軽めのワークアウトにしてください。',
};

export default pack;
