import { ref } from 'vue';

/** 新手引导讲「两条连接」那一步：已经连着的账号平时不显示对照，这时先摊开（composables/useTour.ts 开关它）。 */
export const linksShown = ref(false);
