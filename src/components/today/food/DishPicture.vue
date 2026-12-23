<script setup lang="ts">
/* 左边那盘菜：有照片放照片，没有就用这一类的实物图；还没选类别时是一只空盘子。点它换图。 */
import { computed } from 'vue';
import Icon from '../../Icon.vue';
import ObjectArt from '../../art/ObjectArt.vue';
import { CATEGORIES } from '../../../lib/food/model';
import type { FoodCategory } from '../../../types/food';
import { useMealText } from './meal.i18n';

const props = withDefaults(defineProps<{ category: FoodCategory | null; photo?: string | null; size?: number }>(), { photo: null, size: 172 });
const emit = defineEmits<{ 'update:category': [value: FoodCategory] }>();
const open = defineModel<boolean>('open', { default: false });
const t = useMealText();
const label = computed(() => (props.category ? `${t.value.categories[props.category]} · ${t.value.category}` : t.value.category));
const pick = (value: FoodCategory) => { emit('update:category', value); open.value = false; };
</script>

<template>
  <div class="picture">
    <Transition name="picture-swap" mode="out-in">
      <div v-if="open" key="grid" class="grid" role="group" :aria-label="t.category" @keydown.esc.stop="open = false">
        <button v-for="item in CATEGORIES" :key="item" type="button" :class="['choice', { on: item === category }]" :title="t.categories[item]" :aria-label="t.categories[item]" :aria-pressed="item === category" @click="pick(item)">
          <ObjectArt :name="`food-${item}`" :size="40" flat />
        </button>
      </div>
      <button v-else key="dish" type="button" class="dish" :title="label" :aria-label="label" @click="open = true">
        <img v-if="photo" class="photo" :src="photo" alt="" :width="size" :height="size" draggable="false">
        <ObjectArt v-else-if="category" :name="`food-${category}`" :size="size" />
        <span v-else class="plate" aria-hidden="true"><Icon name="plus" :size="26" /></span>
      </button>
    </Transition>
  </div>
</template>

<style scoped>
.picture { display: grid; place-items: center; width: 180px; min-height: 180px; }
.dish { display: grid; place-items: center; width: 180px; height: 180px; padding: 0; border: 0; border-radius: 50%; background: none; cursor: pointer; transition: transform var(--dur-base) var(--ease-out); }
.dish:hover { transform: scale(1.02); }
.dish:active { transform: scale(.98); }
.photo { width: 168px; height: 168px; border-radius: 50%; object-fit: cover; box-shadow: 0 0 0 1px var(--mat-line), 0 14px 26px -12px var(--object-shadow); }
.plate { display: grid; place-items: center; color: var(--subtle); width: 156px; height: 156px; border-radius: 50%; background: radial-gradient(circle, var(--surface-raised) 0 56%, var(--mat-line-hover) 56.5% 57.5%, var(--surface-raised) 58%); box-shadow: 0 0 0 1px var(--mat-line-hover), 0 14px 26px -12px var(--object-shadow); }
.grid { display: grid; grid-template-columns: repeat(4, 45px); gap: 6px 0; }
.choice { display: grid; place-items: center; width: 45px; height: 52px; padding: 0; border: 0; border-radius: 14px; background: none; cursor: pointer; }
.choice:hover { background: var(--mat-inset); }
.choice.on { background: var(--mat-inset); box-shadow: inset 0 0 0 1.5px var(--accent); }
.picture-swap-enter-active { transition: opacity 180ms var(--ease-enter), transform 180ms var(--ease-out); }
.picture-swap-leave-active { transition: opacity 110ms var(--ease-leave), transform 110ms var(--ease-leave); }
.picture-swap-enter-from, .picture-swap-leave-to { opacity: 0; transform: scale(.94); }
@media (prefers-reduced-motion: reduce) { .dish { transition: none; } .picture-swap-enter-from, .picture-swap-leave-to { transform: none; } }
</style>
