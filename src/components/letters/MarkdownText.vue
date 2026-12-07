<script setup lang="ts">
/**
 * 信纸上的一段 Markdown（作者回信、自己寄出的信）：lib/letters/markdown.ts 解析成树，这里逐个节点画，不用 v-html。
 * 每一块都压在 --paper-line 的整数倍上，横线对得上字；块之间空一行，和以前「空一行分段」的样子一样。
 * 样式不用 scoped：节点由渲染函数画出来，拿不到 scoped 的属性标记；类名都挂在 .letter-md 下面。
 * 链接只开 https（和 open_external_url 的限制一致），点了交给系统浏览器；别的协议只显示文字。
 */
import { computed, h, type VNode, type VNodeArrayChildren } from 'vue';
import { backend } from '../../lib/bridge';
import { parseMarkdown, type MdBlock, type MdInline } from '../../lib/letters/markdown';

const props = defineProps<{ source: string }>();
const blocks = computed(() => parseMarkdown(props.source));

const open = (event: MouseEvent, href: string) => {
  event.preventDefault();
  void backend.openExternalUrl(href).catch(() => undefined);
};

const inline = (nodes: MdInline[]): VNodeArrayChildren => nodes.map((node): VNode | string => {
  switch (node.t) {
    case 'text': return node.v;
    case 'br': return h('br');
    case 'emoji': return h('span', { class: 'md-emoji' }, node.v);
    case 'code': return h('code', { class: 'md-code' }, node.v);
    case 'strong': return h('strong', inline(node.c));
    case 'em': return h('em', inline(node.c));
    case 'del': return h('del', inline(node.c));
    case 'link': return /^https:\/\//i.test(node.href)
      ? h('a', { class: 'md-link', href: node.href, title: node.href, rel: 'noreferrer', onClick: (event: MouseEvent) => open(event, node.href) }, inline(node.c))
      : h('span', inline(node.c));
  }
});

const block = (node: MdBlock, key: number): VNode => {
  switch (node.t) {
    case 'p': return h('p', { key, class: 'no-indent' }, inline(node.c));
    case 'h': return h(`h${node.level + 2}`, { key, class: 'md-heading' }, inline(node.c));
    case 'ul': return h('ul', { key, class: 'md-list' }, node.items.map((item, i) => h('li', { key: i }, inline(item))));
    case 'ol': return h('ol', { key, class: 'md-list', start: node.start }, node.items.map((item, i) => h('li', { key: i }, inline(item))));
    case 'quote': return h('blockquote', { key, class: 'md-quote' }, node.c.map(block));
    case 'pre': return h('pre', { key, class: 'md-pre' }, node.v);
    case 'hr': return h('div', { key, class: 'md-rule', role: 'separator' });
  }
};

const render = () => h('div', { class: 'letter-md' }, blocks.value.map(block));
</script>

<template>
  <component :is="render" />
</template>

<style>
.letter-md { overflow-wrap: anywhere; }
/* 类名写两遍：要压过信纸的 .paper-lines p { margin-bottom } 。 */
.letter-md.letter-md :is(p, h3, h4, h5, ul, ol, blockquote, pre, .md-rule) { margin: 0; }
.letter-md.letter-md > :is(p, h3, h4, h5, ul, ol, blockquote, pre, .md-rule) + *,
.letter-md.letter-md .md-quote > * + * { margin-top: var(--paper-line, 1.7em); }
.letter-md :where(p, li) { white-space: pre-wrap; text-indent: 0; }
.letter-md .md-heading { font: inherit; font-weight: 700; line-height: var(--paper-line, 1.7em); }
.letter-md .md-list { padding-inline-start: 1.6em; }
.letter-md .md-list li { line-height: var(--paper-line, 1.7em); }
.letter-md .md-list li::marker { color: var(--paper-muted, currentColor); }
.letter-md .md-quote { padding-inline-start: .9em; border-inline-start: 3px solid color-mix(in srgb, currentColor 22%, transparent); color: var(--paper-muted, currentColor); }
.letter-md .md-pre, .letter-md .md-code { font-family: var(--font-mono); font-size: .86em; }
.letter-md .md-pre { overflow-x: auto; line-height: var(--paper-line, 1.7em); white-space: pre-wrap; }
.letter-md .md-code { padding: 0 .3em; border-radius: 4px; background: color-mix(in srgb, currentColor 8%, transparent); }
.letter-md .md-link { color: inherit; text-decoration: underline; text-decoration-thickness: 1px; text-underline-offset: 3px; cursor: pointer; }
.letter-md .md-link:hover { text-decoration-thickness: 2px; }
/* 分隔线在信纸上就是多空一行（上下各一行间距），不另画线，免得和横线打架。 */
.letter-md .md-rule { height: 0; }
/* 衬线 / 手写字体里 ❤ ☀ ✔ 是黑白字形：emoji 一律换成系统的彩色 emoji 字体，字号跟着正文。 */
.letter-md .md-emoji { font-family: 'Segoe UI Emoji', 'Apple Color Emoji', 'Noto Color Emoji', 'Twemoji Mozilla', sans-serif; font-style: normal; font-weight: 400; }
</style>
