import { ref } from 'vue';

/** 窄窗口里概览一次只看一列：现在看的是「今天」还是「长期」。宽窗口两列都在，不看它。 */
export type BoardSide = 'today' | 'long';
export const boardSide = ref<BoardSide>('today');
