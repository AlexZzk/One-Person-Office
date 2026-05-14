<template>
  <div class="soul-md-view">
    <div v-if="!content.trim()" class="soul-md-empty">{{ emptyText || '暂无内容' }}</div>
    <template v-else>
      <div class="soul-md-head">
        <div class="soul-md-tabs">
          <button
            v-for="tab in tabs"
            :key="tab.key"
            :class="['soul-md-tab', { active: activeTab === tab.key }]"
            @click="activeTab = tab.key"
          >{{ tab.label }}</button>
        </div>
        <div class="soul-md-meta">
          <span v-if="frontMatter.name" class="soul-md-meta-name">{{ frontMatter.name }}</span>
          <span v-if="frontMatter.description" class="soul-md-meta-desc">· {{ frontMatter.description }}</span>
          <span class="soul-md-meta-sect">{{ sections.length }} 段</span>
        </div>
      </div>

      <!-- Rendered Markdown -->
      <div v-if="activeTab === 'rendered'" class="soul-md-body">
        <!-- TOC sidebar shown when 4+ sections -->
        <aside v-if="sections.length >= 4" class="soul-md-toc">
          <div class="soul-md-toc-title">目录</div>
          <a
            v-for="s in sections"
            :key="s.id"
            :href="`#${s.id}`"
            class="soul-md-toc-link"
            @click.prevent="scrollTo(s.id)"
          >{{ s.title }}</a>
        </aside>
        <article ref="renderedRef" class="soul-md-rendered markdown-body" v-html="renderedHtml" />
      </div>

      <!-- Raw Source -->
      <div v-else class="soul-md-body">
        <pre class="soul-md-source">{{ content }}</pre>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { marked } from 'marked'

const props = withDefaults(defineProps<{
  content: string
  emptyText?: string
  defaultTab?: 'rendered' | 'source'
}>(), {
  emptyText: '',
  defaultTab: 'rendered',
})

const activeTab = ref<'rendered' | 'source'>(props.defaultTab)
const renderedRef = ref<HTMLElement | null>(null)

const tabs = [
  { key: 'rendered' as const, label: '渲染视图' },
  { key: 'source' as const, label: '原始内容' },
]

/**
 * 解析 YAML-ish front matter (--- ... ---) 取 name/description 之类元信息;
 * 失败返回空对象。容错: 不强求 YAML parser,仅匹配简单 key: value 行。
 */
const frontMatter = computed<{ name?: string; description?: string; [key: string]: string | undefined }>(() => {
  const m = props.content.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/)
  if (!m) return {}
  const meta: Record<string, string> = {}
  for (const line of m[1].split('\n')) {
    const kv = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/)
    if (!kv) continue
    meta[kv[1]] = kv[2].trim().replace(/^['"]|['"]$/g, '')
  }
  return meta
})

/**
 * 提取 H2/H3 段落,用于生成 TOC + 锚点跳转。
 */
const sections = computed<Array<{ id: string; title: string; level: number }>>(() => {
  const body = stripFrontMatter(props.content)
  const re = /^(#{1,3})\s+(.+)$/gm
  const out: Array<{ id: string; title: string; level: number }> = []
  let match: RegExpExecArray | null = re.exec(body)
  while (match) {
    const level = match[1].length
    const title = match[2].trim()
    out.push({ id: slugify(title), title, level })
    match = re.exec(body)
  }
  return out
})

const renderedHtml = computed(() => {
  const body = stripFrontMatter(props.content)
  // marked v18 沿用同步签名;开 gfm,breaks=false
  const html = marked.parse(body, { gfm: true, breaks: false, async: false }) as string
  // 给 h1/h2/h3 加 id 以支持 TOC 锚点
  return html.replace(/<h([1-3])>(.+?)<\/h\1>/g, (_, level, txt) => {
    const plain = String(txt).replace(/<[^>]+>/g, '').trim()
    return `<h${level} id="${slugify(plain)}">${txt}</h${level}>`
  })
})

function stripFrontMatter(content: string): string {
  const m = content.match(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/)
  return m ? content.slice(m[0].length) : content
}

function slugify(s: string): string {
  return 'soul-' + s.toLowerCase()
    .replace(/[\s/]+/g, '-')
    .replace(/[^a-z0-9一-龥-]/g, '')
    .slice(0, 60)
}

function scrollTo(id: string) {
  const target = renderedRef.value?.querySelector(`#${CSS.escape(id)}`)
  if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' })
}
</script>

<style scoped>
.soul-md-view {
  background: var(--color-bg-elevated);
  border: 1px solid var(--color-border-light);
  border-radius: 8px;
  overflow: hidden;
}
.soul-md-empty {
  padding: 32px;
  text-align: center;
  color: var(--color-text-tertiary);
  font-size: 13px;
}
.soul-md-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 8px 12px;
  background: var(--color-bg-secondary);
  border-bottom: 1px solid var(--color-border-light);
}
.soul-md-tabs {
  display: flex;
  gap: 4px;
}
.soul-md-tab {
  background: transparent;
  border: 1px solid transparent;
  padding: 4px 12px;
  border-radius: 4px;
  cursor: pointer;
  font-size: 12px;
  color: var(--color-text-secondary);
}
.soul-md-tab:hover {
  background: var(--color-bg-elevated);
  color: var(--color-text-primary);
}
.soul-md-tab.active {
  background: var(--color-bg-elevated);
  color: var(--el-color-primary);
  border-color: var(--color-border-light);
  font-weight: 500;
}
.soul-md-meta {
  font-size: 11px;
  color: var(--color-text-tertiary);
}
.soul-md-meta-name { color: var(--color-text-primary); font-weight: 500; }
.soul-md-meta-desc { margin-left: 4px; }
.soul-md-meta-sect { margin-left: 8px; }

.soul-md-body {
  display: flex;
  gap: 12px;
  max-height: 60vh;
  overflow: auto;
}
.soul-md-toc {
  width: 180px;
  flex-shrink: 0;
  padding: 12px;
  border-right: 1px solid var(--color-border-light);
  font-size: 12px;
  overflow-y: auto;
  position: sticky;
  top: 0;
  align-self: flex-start;
  max-height: 60vh;
}
.soul-md-toc-title {
  font-weight: 600;
  margin-bottom: 6px;
  color: var(--color-text-secondary);
}
.soul-md-toc-link {
  display: block;
  padding: 3px 0;
  color: var(--color-text-secondary);
  text-decoration: none;
  cursor: pointer;
  font-size: 12px;
  line-height: 1.4;
  border-bottom: 1px dashed transparent;
}
.soul-md-toc-link:hover {
  color: var(--el-color-primary);
  border-bottom-color: var(--el-color-primary);
}
.soul-md-rendered {
  flex: 1;
  padding: 16px;
  font-size: 13px;
  line-height: 1.7;
  color: var(--color-text-primary);
}
.soul-md-source {
  flex: 1;
  margin: 0;
  padding: 16px;
  font-family: 'SF Mono', Menlo, Consolas, monospace;
  font-size: 12px;
  white-space: pre-wrap;
  word-break: break-word;
  color: var(--color-text-primary);
  background: var(--color-bg-secondary);
}

/* Markdown styles — 局部受限,不全局污染 */
.soul-md-rendered :deep(h1),
.soul-md-rendered :deep(h2),
.soul-md-rendered :deep(h3) {
  margin: 18px 0 8px;
  font-weight: 600;
  color: var(--color-text-primary);
  scroll-margin-top: 12px;
}
.soul-md-rendered :deep(h1) { font-size: 18px; border-bottom: 1px solid var(--color-border-light); padding-bottom: 6px; }
.soul-md-rendered :deep(h2) { font-size: 16px; }
.soul-md-rendered :deep(h3) { font-size: 14px; color: var(--color-text-secondary); }
.soul-md-rendered :deep(p)  { margin: 6px 0; }
.soul-md-rendered :deep(ul),
.soul-md-rendered :deep(ol) { margin: 6px 0 6px 22px; }
.soul-md-rendered :deep(li) { margin: 2px 0; }
.soul-md-rendered :deep(code) {
  background: var(--color-bg-secondary);
  padding: 1px 6px;
  border-radius: 3px;
  font-family: 'SF Mono', Menlo, Consolas, monospace;
  font-size: 12px;
}
.soul-md-rendered :deep(pre) {
  background: var(--color-bg-secondary);
  padding: 10px 12px;
  border-radius: 6px;
  overflow-x: auto;
  font-size: 12px;
  line-height: 1.5;
  margin: 8px 0;
}
.soul-md-rendered :deep(pre code) {
  background: transparent;
  padding: 0;
}
.soul-md-rendered :deep(blockquote) {
  margin: 8px 0;
  padding: 4px 12px;
  border-left: 3px solid var(--el-color-primary-light-5);
  color: var(--color-text-secondary);
  background: var(--color-bg-secondary);
}
.soul-md-rendered :deep(hr) {
  border: none;
  border-top: 1px solid var(--color-border-light);
  margin: 16px 0;
}
.soul-md-rendered :deep(table) {
  border-collapse: collapse;
  margin: 8px 0;
  font-size: 12px;
}
.soul-md-rendered :deep(th),
.soul-md-rendered :deep(td) {
  border: 1px solid var(--color-border-light);
  padding: 4px 8px;
}
.soul-md-rendered :deep(th) {
  background: var(--color-bg-secondary);
  font-weight: 600;
}
.soul-md-rendered :deep(a) {
  color: var(--el-color-primary);
  text-decoration: none;
}
.soul-md-rendered :deep(a:hover) {
  text-decoration: underline;
}
</style>
