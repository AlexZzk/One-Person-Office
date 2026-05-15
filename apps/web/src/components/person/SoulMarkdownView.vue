<template>
  <div class="soul-md-view">
    <div v-if="!innerContent.trim() && !editable" class="soul-md-empty">
      {{ emptyText || '暂无 SOUL 文件内容' }}
    </div>

    <template v-else>
      <!-- 头部：name · description + tab 切换 -->
      <div class="soul-md-head">
        <div class="soul-md-identity">
          <span v-if="frontMatter.name" class="soul-md-identity-name">{{ frontMatter.name }}</span>
          <span v-if="frontMatter.description" class="soul-md-identity-desc"
            :title="frontMatter.description">
            · {{ frontMatter.description.split('\n')[0] }}
          </span>
          <span v-else-if="!frontMatter.name" class="soul-md-identity-desc">SOUL 档案</span>
        </div>
        <div class="soul-md-tabs">
          <button
            v-for="tab in tabs"
            :key="tab.key"
            :class="['soul-md-tab', { active: activeTab === tab.key }]"
            @click="activeTab = tab.key"
          >{{ tab.label }}</button>
        </div>
      </div>

      <!-- ───── 结构视图 ───── -->
      <div v-if="activeTab === 'structured'" class="soul-md-structured">
        <!-- Frontmatter 卡 -->
        <div class="soul-card frontmatter-card">
          <div class="soul-card-head">
            <span class="soul-card-title">身份元信息</span>
            <span class="soul-card-hint">YAML frontmatter</span>
          </div>
          <div class="soul-card-body">
            <div class="fm-row">
              <span class="fm-label">name</span>
              <template v-if="editable">
                <el-input
                  v-model="frontMatterDraft.name"
                  size="small"
                  placeholder="角色 slug, 例: alex-soul"
                  @change="commitFrontMatter"
                />
              </template>
              <span v-else class="fm-value mono">{{ frontMatter.name || '—' }}</span>
            </div>
            <div class="fm-row">
              <span class="fm-label">description</span>
              <template v-if="editable">
                <el-input
                  v-model="frontMatterDraft.description"
                  type="textarea"
                  :rows="2"
                  size="small"
                  placeholder="一段话描述这个 SOUL 是谁、用途"
                  @change="commitFrontMatter"
                />
              </template>
              <span v-else class="fm-value">{{ frontMatter.description || '—' }}</span>
            </div>
          </div>
        </div>

        <!-- 各章节 -->
        <div
          v-for="(sec, idx) in sections"
          :key="sec.id"
          class="soul-card section-card"
          :data-kind="sec.kind"
        >
          <div class="soul-card-head">
            <span class="soul-section-icon">{{ sectionIcon(sec.title) }}</span>
            <template v-if="editable">
              <el-input
                v-model="sec.title"
                size="small"
                class="soul-section-title-input"
                @change="onSectionChange"
              />
            </template>
            <span v-else class="soul-card-title">{{ sec.title }}</span>
            <span class="soul-card-kind">{{ kindLabel(sec.kind) }}</span>
            <el-button
              v-if="editable"
              size="small"
              text
              type="danger"
              class="soul-section-del"
              @click="removeSection(idx)"
            >移除</el-button>
          </div>

          <div class="soul-card-body">
            <!-- list kind: 项目列表 -->
            <template v-if="sec.kind === 'list'">
              <template v-if="editable">
                <div class="chip-editor">
                  <el-tag
                    v-for="(item, i) in sec.items"
                    :key="`${sec.id}-${i}`"
                    closable
                    size="small"
                    class="chip-tag"
                    :type="chipType(sec.title)"
                    @close="sec.items!.splice(i, 1); onSectionChange()"
                  >{{ item }}</el-tag>
                  <el-input
                    v-model="sec.draft"
                    size="small"
                    :placeholder="addChipPlaceholder(sec.title)"
                    style="width: 220px"
                    @keyup.enter="addChip(sec)"
                  />
                </div>
              </template>
              <template v-else>
                <div v-if="sec.items?.length" class="chip-cloud">
                  <el-tag
                    v-for="(item, i) in sec.items"
                    :key="`${sec.id}-${i}`"
                    size="small"
                    class="chip-tag"
                    :type="chipType(sec.title)"
                  >{{ item }}</el-tag>
                </div>
                <div v-else class="soul-section-empty">（暂无条目）</div>
              </template>
            </template>

            <!-- paragraph kind: 段落 -->
            <template v-else-if="sec.kind === 'paragraph'">
              <template v-if="editable">
                <el-input
                  v-model="sec.text"
                  type="textarea"
                  :rows="textareaRows(sec.text)"
                  size="default"
                  :placeholder="paragraphPlaceholder(sec.title)"
                  @change="onSectionChange"
                />
              </template>
              <p v-else-if="sec.text" class="soul-paragraph">{{ sec.text }}</p>
              <div v-else class="soul-section-empty">（暂无内容）</div>
            </template>

            <!-- mixed: 既有列表又有段落 -->
            <template v-else>
              <template v-if="editable">
                <el-input
                  v-model="sec.rawBody"
                  type="textarea"
                  :rows="textareaRows(sec.rawBody)"
                  size="default"
                  placeholder="复合段落（可混合 markdown 列表与段落）"
                  @change="onSectionChange"
                />
              </template>
              <div v-else class="soul-mixed markdown-body" v-html="renderInline(sec.rawBody || '')"></div>
            </template>
          </div>
        </div>

        <!-- 新增段落 -->
        <div v-if="editable" class="soul-add-row">
          <el-input
            v-model="newSectionDraft"
            size="small"
            placeholder="段落标题（例: 决策启发式 / 表达DNA / Agentic Protocol）"
            style="width: 320px"
            @keyup.enter="addSection"
          />
          <el-select v-model="newSectionKind" size="small" style="width: 120px; margin-left: 8px">
            <el-option value="paragraph" label="段落" />
            <el-option value="list" label="列表" />
          </el-select>
          <el-button size="small" type="primary" :icon="Plus" @click="addSection" style="margin-left: 8px">
            添加段落
          </el-button>
        </div>
      </div>

      <!-- ───── 渲染视图 ───── -->
      <div v-else-if="activeTab === 'rendered'" class="soul-md-rendered-wrap">
        <aside v-if="renderTOC.length >= 3" class="soul-md-toc">
          <div class="soul-md-toc-title">目录</div>
          <a
            v-for="t in renderTOC"
            :key="t.id"
            :href="`#${t.id}`"
            class="soul-md-toc-link"
            @click.prevent="scrollTo(t.id)"
          >{{ t.title }}</a>
        </aside>
        <article ref="renderedRef" class="soul-md-rendered markdown-body" v-html="renderedHtml" />
      </div>

      <!-- ───── 原文视图 ───── -->
      <div v-else class="soul-md-source-wrap">
        <pre class="soul-md-source">{{ innerContent }}</pre>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { marked } from 'marked'
import { Plus } from '@element-plus/icons-vue'

type Kind = 'list' | 'paragraph' | 'mixed'

interface Section {
  id: string
  title: string
  level: number
  kind: Kind
  items?: string[]
  text?: string
  rawBody?: string
  draft?: string  // chip add draft
}

const props = withDefaults(defineProps<{
  content: string
  emptyText?: string
  editable?: boolean
  defaultTab?: 'structured' | 'rendered' | 'source'
}>(), {
  emptyText: '',
  editable: false,
  defaultTab: 'structured',
})

const emit = defineEmits<{
  (e: 'update:content', value: string): void
}>()

// ── Local mirror of content (edit drafts live here) ────────────────────────
const innerContent = ref(props.content || '')
const activeTab = ref<'structured' | 'rendered' | 'source'>(props.defaultTab)

const tabs = computed(() => [
  { key: 'structured' as const, label: '结构' },
  { key: 'rendered' as const, label: '渲染' },
  { key: 'source' as const, label: '原文' },
])

// ── Parsed model ──────────────────────────────────────────────────────────
const frontMatter = ref<Record<string, string>>({})
const frontMatterDraft = ref<{ name: string; description: string }>({ name: '', description: '' })
const sections = ref<Section[]>([])

const newSectionDraft = ref('')
const newSectionKind = ref<Kind>('paragraph')

// ── Watch external content changes ────────────────────────────────────────
watch(() => props.content, (val) => {
  if (val === innerContent.value) return
  innerContent.value = val || ''
  parseContent(innerContent.value)
}, { immediate: true })

function parseContent(raw: string) {
  const { meta, body } = extractFrontMatter(raw)
  frontMatter.value = meta
  frontMatterDraft.value = {
    name: meta.name ?? '',
    description: meta.description ?? '',
  }
  sections.value = extractSections(body)
}

function extractFrontMatter(raw: string): { meta: Record<string, string>; body: string } {
  const matched = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/)
  if (!matched) return { meta: {}, body: raw }
  const meta: Record<string, string> = {}
  const lines = matched[1].split('\n')
  let i = 0
  while (i < lines.length) {
    const row = lines[i]
    const m = row.match(/^([A-Za-z0-9_-]+):\s*(.*)$/)
    if (!m) { i += 1; continue }
    const key = m[1]
    const val = m[2]
    if (val === '|') {
      i += 1
      const block: string[] = []
      while (i < lines.length && (/^\s{2,}/.test(lines[i]) || lines[i] === '')) {
        block.push(lines[i].replace(/^\s{0,2}/, ''))
        i += 1
      }
      meta[key] = block.join('\n').trim()
      continue
    }
    meta[key] = val.trim().replace(/^['"]|['"]$/g, '')
    i += 1
  }
  return { meta, body: raw.slice(matched[0].length) }
}

function extractSections(body: string): Section[] {
  // 跳过开头的 H1（标题）。从 H2/H3 起切分。
  const out: Section[] = []
  const re = /(?:^|\n)(#{2,3})\s+([^\n#]+)\n([\s\S]*?)(?=\n#{2,3}\s|$)/g
  let m: RegExpExecArray | null = re.exec(body)
  let idx = 0
  while (m) {
    const level = m[1].length
    const title = m[2].trim()
    const rawBody = m[3].trim()
    const kind = classifyKind(title, rawBody)
    const sec: Section = {
      id: `sec-${idx++}-${slugify(title)}`,
      title,
      level,
      kind,
      rawBody,
    }
    if (kind === 'list') sec.items = parseList(rawBody)
    else if (kind === 'paragraph') sec.text = rawBody
    sec.draft = ''
    out.push(sec)
    m = re.exec(body)
  }
  return out
}

// 已知 SOUL 段落分类：来源于 soul-profile.service.ts 的 generator + parser
const LIST_HINT = /^(核心心智模型|Core\s*Mental\s*Models|决策启发式|Decision\s*Heuristics|价值观与反模式|Values|性格特质|Personality|Traits|核心价值观)$/i
const PARAGRAPH_HINT = /^(身份卡|Who\s*I\s*Am|背景故事|背景|Backstory|表达DNA|Expression\s*DNA|沟通风格|Communication\s*Style|使用说明|Usage|Agentic\s*Protocol|回答工作流|角色扮演规则|Roleplay\s*Rules)$/i

function classifyKind(title: string, body: string): Kind {
  if (LIST_HINT.test(title)) return 'list'
  if (PARAGRAPH_HINT.test(title)) return 'paragraph'
  // 启发式：bullet 行占比 ≥ 60% 且至少 2 条 → list
  const lines = body.split('\n').map(l => l.trim()).filter(Boolean)
  if (lines.length >= 2) {
    const bullets = lines.filter(l => /^([-*]|\d+\.)\s+/.test(l)).length
    if (bullets / lines.length >= 0.6) return 'list'
  }
  // 段落但里面带 list 标记的少量 → mixed
  if (/^([-*]|\d+\.)\s+/m.test(body) && !/^([-*]|\d+\.)\s+/.test(body)) return 'mixed'
  return 'paragraph'
}

function parseList(body: string): string[] {
  return body.split('\n')
    .map(l => l.replace(/^\s*([-*]|\d+\.)\s+/, '').trim())
    .filter(Boolean)
}

// ── Rebuild markdown from structured model ────────────────────────────────
function rebuildMarkdown(): string {
  const lines: string[] = []
  const fm = frontMatterDraft.value
  const fmKeys = Object.keys(frontMatter.value)
  const hasFM = fm.name || fm.description || fmKeys.length
  if (hasFM) {
    lines.push('---')
    if (fm.name) lines.push(`name: ${fm.name}`)
    if (fm.description) {
      if (fm.description.includes('\n')) {
        lines.push('description: |')
        lines.push(...fm.description.split('\n').map(l => `  ${l}`))
      } else {
        lines.push(`description: ${fm.description}`)
      }
    }
    // preserve any unknown frontmatter keys
    for (const k of fmKeys) {
      if (k === 'name' || k === 'description') continue
      const v = frontMatter.value[k]
      if (v) lines.push(`${k}: ${v}`)
    }
    lines.push('---')
    lines.push('')
  }
  // 保留原 H1 标题（如果用户在原文有的话），否则跳过
  for (const sec of sections.value) {
    const heading = '#'.repeat(sec.level) + ' ' + sec.title
    lines.push(heading)
    if (sec.kind === 'list') {
      const items = sec.items ?? []
      if (items.length) lines.push(...items.map(i => `- ${i}`))
      lines.push('')
    } else if (sec.kind === 'paragraph') {
      if (sec.text) lines.push(sec.text)
      lines.push('')
    } else {
      // mixed: keep rawBody as-is
      if (sec.rawBody) lines.push(sec.rawBody)
      lines.push('')
    }
  }
  return lines.join('\n').trimEnd() + '\n'
}

function commitFrontMatter() {
  if (!props.editable) return
  emitContent()
}

function onSectionChange() {
  if (!props.editable) return
  emitContent()
}

function addChip(sec: Section) {
  const v = (sec.draft ?? '').trim()
  if (!v) return
  if (!sec.items) sec.items = []
  // 支持以中英逗号 / 换行批量
  for (const item of v.split(/[，,\n]/).map(s => s.trim()).filter(Boolean)) {
    if (!sec.items.includes(item)) sec.items.push(item)
  }
  sec.draft = ''
  onSectionChange()
}

function addSection() {
  const title = newSectionDraft.value.trim()
  if (!title) return
  const kind = newSectionKind.value
  const idx = sections.value.length
  sections.value.push({
    id: `sec-${idx}-${slugify(title)}-${Date.now()}`,
    title,
    level: 2,
    kind,
    items: kind === 'list' ? [] : undefined,
    text: kind === 'paragraph' ? '' : undefined,
    rawBody: kind === 'mixed' ? '' : undefined,
    draft: '',
  })
  newSectionDraft.value = ''
  onSectionChange()
}

function removeSection(idx: number) {
  sections.value.splice(idx, 1)
  onSectionChange()
}

function emitContent() {
  const next = rebuildMarkdown()
  innerContent.value = next
  emit('update:content', next)
}

// ── Cosmetic helpers ──────────────────────────────────────────────────────
function sectionIcon(title: string): string {
  if (/身份卡|Who\s*I\s*Am/i.test(title)) return '🪪'
  if (/核心心智模型|Mental\s*Models/i.test(title)) return '🧠'
  if (/决策启发式|Heuristics/i.test(title)) return '🎯'
  if (/表达DNA|Expression|沟通风格|Communication/i.test(title)) return '💬'
  if (/价值观|Values/i.test(title)) return '⚖️'
  if (/背景|Backstory/i.test(title)) return '📖'
  if (/使用说明|Usage|Agentic\s*Protocol|回答工作流|Roleplay/i.test(title)) return '⚙️'
  if (/性格|Personality|Traits/i.test(title)) return '✨'
  return '📌'
}

function chipType(title: string): '' | 'success' | 'warning' | 'info' | 'danger' {
  if (/价值观|Values/i.test(title)) return 'warning'
  if (/性格|Personality|Traits|核心心智模型|Mental\s*Models/i.test(title)) return 'success'
  if (/决策启发式|Heuristics/i.test(title)) return 'info'
  return ''
}

function addChipPlaceholder(title: string): string {
  if (/价值观|Values/i.test(title)) return '回车添加价值观 / 反模式'
  if (/决策启发式|Heuristics/i.test(title)) return '回车添加一条决策准则'
  if (/性格|Personality/i.test(title)) return '回车添加一条特质'
  if (/心智模型|Mental\s*Models/i.test(title)) return '回车添加一条心智模型'
  return '输入后回车 (逗号可批量)'
}

function paragraphPlaceholder(title: string): string {
  if (/身份卡/i.test(title)) return '一段话写清这个角色是谁、职能、立场'
  if (/背景|Backstory/i.test(title)) return '成长经历 / 关键事件 / 形成性格的根源'
  if (/表达DNA|Expression|沟通风格|Communication/i.test(title)) return '说话偏好：简洁还是详细、先结论还是先铺垫、什么不说、口头禅...'
  if (/使用说明|Usage/i.test(title)) return '什么时候激活这个 SOUL；适用 / 不适用场景'
  if (/Agentic\s*Protocol|回答工作流/i.test(title)) return '接到任务的执行步骤 / 思考路径'
  return '段落内容（支持 markdown 行内格式）'
}

function kindLabel(k: Kind): string {
  return k === 'list' ? '列表' : k === 'paragraph' ? '段落' : '混合'
}

function textareaRows(text?: string): number {
  if (!text) return 3
  const lines = text.split('\n').length
  return Math.max(3, Math.min(lines + 1, 12))
}

// ── 渲染视图 (markdown → html) ────────────────────────────────────────────
const renderedHtml = computed(() => {
  const body = stripFrontMatter(innerContent.value)
  const html = marked.parse(body, { gfm: true, breaks: false, async: false }) as string
  return html.replace(/<h([1-3])>(.+?)<\/h\1>/g, (_, lvl, txt) => {
    const plain = String(txt).replace(/<[^>]+>/g, '').trim()
    return `<h${lvl} id="${tocId(plain)}">${txt}</h${lvl}>`
  })
})

const renderTOC = computed<Array<{ id: string; title: string; level: number }>>(() => {
  const body = stripFrontMatter(innerContent.value)
  const re = /^(#{1,3})\s+(.+)$/gm
  const out: Array<{ id: string; title: string; level: number }> = []
  let m = re.exec(body)
  while (m) {
    out.push({ id: tocId(m[2].trim()), title: m[2].trim(), level: m[1].length })
    m = re.exec(body)
  }
  return out
})

function renderInline(md: string): string {
  return marked.parse(md, { gfm: true, breaks: false, async: false }) as string
}

function stripFrontMatter(raw: string): string {
  const m = raw.match(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/)
  return m ? raw.slice(m[0].length) : raw
}

function slugify(s: string): string {
  return s.toLowerCase().replace(/[\s/]+/g, '-').replace(/[^a-z0-9一-龥-]/g, '').slice(0, 60)
}

function tocId(s: string): string {
  return 'soul-' + slugify(s)
}

const renderedRef = ref<HTMLElement | null>(null)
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

/* head */
.soul-md-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 10px 14px;
  background: var(--color-bg-secondary);
  border-bottom: 1px solid var(--color-border-light);
  gap: 12px;
}
.soul-md-identity {
  display: flex;
  align-items: baseline;
  gap: 6px;
  font-size: 13px;
  min-width: 0;
  flex: 1;
}
.soul-md-identity-name {
  color: var(--color-text-primary);
  font-weight: 600;
  font-family: 'SF Mono', Menlo, Consolas, monospace;
}
.soul-md-identity-desc {
  color: var(--color-text-tertiary);
  font-size: 12px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.soul-md-tabs { display: flex; gap: 4px; flex-shrink: 0; }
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

/* ─── 结构视图 ─── */
.soul-md-structured {
  padding: 14px;
  max-height: 70vh;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.soul-card {
  border: 1px solid var(--color-border-light);
  border-radius: 8px;
  background: var(--color-bg-elevated);
  overflow: hidden;
}
.soul-card-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  background: var(--color-bg-secondary);
  border-bottom: 1px solid var(--color-border-light);
  font-size: 13px;
}
.soul-card-title {
  font-weight: 600;
  color: var(--color-text-primary);
  flex: 1;
  min-width: 0;
}
.soul-card-hint {
  font-size: 11px;
  color: var(--color-text-tertiary);
  font-family: 'SF Mono', Menlo, Consolas, monospace;
}
.soul-card-kind {
  font-size: 11px;
  color: var(--color-text-tertiary);
  padding: 1px 6px;
  border: 1px solid var(--color-border-light);
  border-radius: 3px;
}
.soul-section-icon { font-size: 14px; }
.soul-section-title-input { flex: 1; max-width: 300px; }
.soul-section-del { margin-left: auto; }
.soul-card-body {
  padding: 12px 14px;
  font-size: 13px;
  line-height: 1.7;
}
.soul-section-empty {
  color: var(--color-text-tertiary);
  font-size: 12px;
  font-style: italic;
}

/* frontmatter card */
.frontmatter-card .soul-card-head {
  background: linear-gradient(90deg, var(--color-bg-secondary), transparent);
}
.fm-row {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  margin-bottom: 8px;
}
.fm-row:last-child { margin-bottom: 0; }
.fm-label {
  width: 100px;
  flex-shrink: 0;
  color: var(--color-text-secondary);
  font-family: 'SF Mono', Menlo, Consolas, monospace;
  font-size: 12px;
  padding-top: 6px;
}
.fm-value {
  flex: 1;
  color: var(--color-text-primary);
  word-break: break-word;
  padding-top: 6px;
}
.fm-value.mono { font-family: 'SF Mono', Menlo, Consolas, monospace; }

/* list kind */
.chip-cloud, .chip-editor {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
}
.chip-tag {
  margin: 0;
}

/* paragraph kind */
.soul-paragraph {
  margin: 0;
  white-space: pre-wrap;
  word-break: break-word;
  color: var(--color-text-primary);
}

/* mixed kind */
.soul-mixed :deep(p) { margin: 4px 0; }
.soul-mixed :deep(ul) { margin: 4px 0 4px 18px; }
.soul-mixed :deep(li) { margin: 2px 0; }

/* add row */
.soul-add-row {
  display: flex;
  align-items: center;
  padding: 8px 4px;
  border: 1px dashed var(--color-border-light);
  border-radius: 6px;
  background: var(--color-bg-secondary);
}

/* ─── 渲染视图 ─── */
.soul-md-rendered-wrap {
  display: flex;
  gap: 12px;
  max-height: 70vh;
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
  max-height: 70vh;
}
.soul-md-toc-title { font-weight: 600; margin-bottom: 6px; color: var(--color-text-secondary); }
.soul-md-toc-link {
  display: block;
  padding: 3px 0;
  color: var(--color-text-secondary);
  text-decoration: none;
  font-size: 12px;
  line-height: 1.4;
  cursor: pointer;
}
.soul-md-toc-link:hover {
  color: var(--el-color-primary);
}
.soul-md-rendered {
  flex: 1;
  padding: 16px;
  font-size: 13px;
  line-height: 1.7;
  color: var(--color-text-primary);
}

/* ─── 原文视图 ─── */
.soul-md-source-wrap { max-height: 70vh; overflow: auto; }
.soul-md-source {
  margin: 0;
  padding: 16px;
  font-family: 'SF Mono', Menlo, Consolas, monospace;
  font-size: 12px;
  white-space: pre-wrap;
  word-break: break-word;
  color: var(--color-text-primary);
  background: var(--color-bg-secondary);
}

/* markdown styles within rendered view */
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
.soul-md-rendered :deep(pre code) { background: transparent; padding: 0; }
.soul-md-rendered :deep(blockquote) {
  margin: 8px 0;
  padding: 4px 12px;
  border-left: 3px solid var(--el-color-primary-light-5);
  color: var(--color-text-secondary);
  background: var(--color-bg-secondary);
}
.soul-md-rendered :deep(a) {
  color: var(--el-color-primary);
  text-decoration: none;
}
.soul-md-rendered :deep(a:hover) { text-decoration: underline; }
</style>
