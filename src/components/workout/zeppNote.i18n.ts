import { defineMessages, useMessages } from '../../i18n';

/** 运动详情「你的感受」里的 Zepp 备注，和把 RPE、备注写回 Zepp。 */
const messages = defineMessages(
  {
    heading: 'Zepp 里的备注',
    empty: '还没有备注',
    edit: '编辑',
    cancel: '取消',
    placeholder: '这次练得怎么样',
    writeBack: '写回 Zepp',
    writeHint: (rpe: number | null) => (rpe === null
      ? '写进 Zepp 之后会从云端重取这一场，确认 Zepp 真的收下了。'
      : `连同上面的 RPE ${rpe} 一起写进 Zepp，再从云端重取这一场确认。`),
    writing: '正在写回 Zepp…',
    done: 'Zepp 已收下',
    notTaken: (what: string) => `已经发给 Zepp，但重取回来的${what}还是旧的。稍后再点一次「从云端重取」看看。`,
    whatRpe: ' RPE',
    whatNote: '备注',
    whatBoth: ' RPE 和备注',
  },
  {
    heading: 'Note in Zepp',
    empty: 'No note yet',
    edit: 'Edit',
    cancel: 'Cancel',
    placeholder: 'How did it go?',
    writeBack: 'Save to Zepp',
    writeHint: (rpe: number | null) => (rpe === null
      ? 'After saving, ZeppBridge fetches this workout from the cloud again to confirm Zepp kept it.'
      : `Saves RPE ${rpe} from above along with it, then fetches this workout again to confirm.`),
    writing: 'Saving to Zepp…',
    done: 'Saved in Zepp',
    notTaken: (what: string) => `Sent to Zepp, but the ${what} fetched back is still the old one. Try “Fetch from cloud again” in a little while.`,
    whatRpe: 'RPE',
    whatNote: 'note',
    whatBoth: 'RPE and note',
  },
);

export const useZeppNoteText = () => useMessages(messages);
