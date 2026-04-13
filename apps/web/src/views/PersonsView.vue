<template>
  <!-- ══════════════════════════════════════════════════════════════
       GRID MODE  — /persons (no person selected)
  ══════════════════════════════════════════════════════════════ -->
  <div v-if="!selectedId" class="persons-view">
    <div class="page-header">
      <div>
        <h1 class="page-title">Persons</h1>
        <p class="page-subtitle">{{ store.list.length }} 个成员</p>
      </div>
      <el-button type="primary" :icon="Plus" @click="showCreate = true">
        创建 Person
      </el-button>
    </div>

    <div class="filter-bar">
      <el-input
        v-model="gridSearch"
        placeholder="搜索姓名或职能…"
        :prefix-icon="Search"
        clearable
        style="width: 240px"
      />
      <div class="filter-tabs">
        <button
          v-for="tab in filterTabs"
          :key="tab.value"
          class="filter-tab"
          :class="{ active: gridFilter === tab.value }"
          @click="gridFilter = tab.value"
        >
          {{ tab.label }}
          <span class="tab-count">{{ tab.count }}</span>
        </button>
      </div>
    </div>

    <div v-if="store.loading" class="grid-skeleton">
      <el-skeleton v-for="i in 6" :key="i" animated class="skeleton-card">
        <template #template>
          <el-skeleton-item variant="image" style="height: 160px; border-radius: 10px" />
        </template>
      </el-skeleton>
    </div>
    <div v-else-if="!gridFiltered.length" class="empty-state">
      <el-empty
        :description="gridSearch ? `没有匹配「${gridSearch}」的结果` : '还没有 Person'"
        :image-size="80"
      />
    </div>
    <div v-else class="persons-grid">
      <PersonCard
        v-for="p in gridFiltered"
        :key="p.id"
        :person="p"
        @click="selectPerson(p.id)"
        @chat="goChatWith(p.id)"
      />
    </div>

    <CreatePersonDialog v-model="showCreate" @created="onCreated" />
  </div>

  <!-- ══════════════════════════════════════════════════════════════
       SPLIT MODE  — /persons/:id (person selected)
  ══════════════════════════════════════════════════════════════ -->
  <div v-else class="persons-split">

    <!-- ── Left sidebar: person list ──────────────────────────────── -->
    <aside class="split-sidebar">
      <!-- Search + filter -->
      <div class="split-sidebar-top">
        <el-input
          v-model="sidebarSearch"
          placeholder="搜索…"
          :prefix-icon="Search"
          clearable
          size="small"
        />
        <div class="sidebar-filter-row">
          <button
            v-for="tab in sidebarFilterTabs"
            :key="tab.value"
            class="sf-tab"
            :class="{ active: sidebarFilter === tab.value }"
            @click="sidebarFilter = tab.value"
          >{{ tab.label }}</button>
        </div>
      </div>

      <!-- Person list -->
      <div class="sidebar-person-list">
        <div
          v-for="p in sidebarFiltered"
          :key="p.id"
          class="sidebar-person-item"
          :class="{ active: p.id === selectedId }"
          @click="selectPerson(p.id)"
        >
          <PersonAvatar :name="p.identity.name" :type="p.cognitiveType" size="sm" class="sp-avatar" />
          <div class="sp-info">
            <div class="sp-name">{{ p.identity.name }}</div>
            <div class="sp-role">{{ p.identity.role }}</div>
          </div>
          <div class="sp-dot" :class="p.state.activityStatus" />
        </div>
      </div>

      <!-- Bottom: back + create -->
      <div class="split-sidebar-bottom">
        <el-button text :icon="ArrowLeft" size="small" @click="router.push('/persons')">全部</el-button>
        <el-button text :icon="Plus" size="small" @click="showCreate = true">新建</el-button>
      </div>
    </aside>

    <!-- ── Right: detail panel ─────────────────────────────────────── -->
    <main class="split-detail" v-if="person">

      <!-- Person header -->
      <div class="detail-hero">
        <PersonAvatar :name="person.identity.name" :type="person.cognitiveType" size="lg" />
        <div class="hero-body">
          <div class="hero-name">{{ person.identity.name }}</div>
          <div class="hero-role">{{ person.identity.role }}</div>
          <div class="hero-tags">
            <el-tag :color="typeColor" size="small" class="type-tag-chip">
              {{ cogTypeLabel(person.cognitiveType) }}
            </el-tag>
            <el-tag :type="statusTagType" size="small">{{ statusLabel }}</el-tag>
            <el-tag :type="activityTagType" size="small">{{ activityStatusLabel }}</el-tag>
          </div>
        </div>
        <div class="hero-actions">
          <el-button type="primary" :icon="ChatDotRound" size="small" @click="goChatWith(person.id)">
            开始会话
          </el-button>
          <el-button :icon="Delete" text type="danger" size="small" @click="handleDelete" />
        </div>
      </div>

      <!-- Detail tabs -->
      <div class="detail-tabs-bar">
        <button
          v-for="tab in detailTabs"
          :key="tab.key"
          class="detail-tab"
          :class="{ active: activeTab === tab.key }"
          @click="activeTab = tab.key"
        >
          <span class="tab-icon">{{ tab.icon }}</span>
          {{ tab.label }}
        </button>
      </div>

      <!-- Tab content (scrollable) -->
      <div class="detail-tab-content">

        <!-- ── 资料 tab ─────────────────────────────────────────────── -->
        <div v-if="activeTab === 'info'" class="tab-info">
          <section class="info-section">
            <div class="section-label">
              SOUL 概览
              <el-button text size="small" @click="activeTab = 'soul'">进入 SOUL 工作台</el-button>
            </div>
            <div class="info-row">
              <span class="info-key">SOUL 文件</span>
              <div class="soul-file-status">
                <el-tag :type="soulProfile.exists ? 'success' : 'info'" size="small">
                  {{ soulProfile.exists ? `已配置（${soulProfile.format === 'json' ? 'JSON' : 'Markdown'}）` : '未配置（使用内置SOUL）' }}
                </el-tag>
                <el-button v-if="soulProfile.exists" text type="danger" size="small" @click="handleDeleteSoulProfile">
                  删除文件
                </el-button>
              </div>
            </div>
            <div v-if="person.soul.backstory" class="info-row">
              <span class="info-key">背景故事</span>
              <p class="info-val backstory">{{ person.soul.backstory }}</p>
            </div>
            <div v-if="person.soul.personality.length" class="info-row">
              <span class="info-key">性格特质</span>
              <div class="tag-cloud">
                <el-tag v-for="t in person.soul.personality" :key="t" size="small" class="soul-chip">{{ t }}</el-tag>
              </div>
            </div>
            <div v-if="person.soul.values.length" class="info-row">
              <span class="info-key">核心价值观</span>
              <div class="tag-cloud">
                <el-tag v-for="v in person.soul.values" :key="v" size="small" type="warning" class="soul-chip">{{ v }}</el-tag>
              </div>
            </div>
            <div v-if="person.soul.communicationStyle" class="info-row">
              <span class="info-key">沟通风格</span>
              <p class="info-val">{{ person.soul.communicationStyle }}</p>
            </div>
            <div v-if="!person.soul.backstory && !person.soul.personality.length && !person.soul.values.length" class="info-empty">
              暂无 SOUL 配置
            </div>
          </section>

          <section class="info-section">
            <div class="section-label">
              大脑配置
              <el-button text size="small" :icon="Setting" @click="showCognitionEdit = true">配置</el-button>
            </div>
            <template v-if="person.cognition?.mode === 'LLM' && person.cognition.llm">
              <div class="info-row">
                <span class="info-key">模型来源</span>
                <el-tag size="small" :type="person.cognition.modelSource === 'company' ? 'success' : 'info'">
                  {{ person.cognition.modelSource === 'company' ? '公司统一' : '独立配置' }}
                </el-tag>
              </div>
              <div class="info-row">
                <span class="info-key">提供商 / 模型</span>
                <span class="info-val mono">{{ person.cognition.llm.provider }} / {{ person.cognition.llm.model }}</span>
              </div>
              <div class="info-row">
                <span class="info-key">API Token</span>
                <el-tag :type="person.cognition.llm.hasCredential ? 'success' : 'danger'" size="small">
                  {{ person.cognition.llm.hasCredential ? '已配置' : '未配置' }}
                </el-tag>
              </div>
            </template>
            <div v-else class="info-empty">
              未配置大脑
              <el-button text size="small" @click="showCognitionEdit = true">立即配置</el-button>
            </div>
          </section>
        </div>

        <!-- ── SOUL tab ────────────────────────────────────────────────────── -->
        <div v-else-if="activeTab === 'soul'" class="tab-soul">
          <section class="soul-workbench-card">
            <div class="soul-head">
              <div>
                <h3>SOUL 工作台</h3>
                <p>通过可视化方式引导生成、查看并修改 Person 的 SOUL。</p>
              </div>
              <div class="soul-actions">
                <el-button text size="small" @click="openSoulDialog">导入文件</el-button>
                <el-button text size="small" @click="handleGenerateSoulProfile">生成文件</el-button>
                <el-button
                  v-if="soulProfile.exists"
                  text
                  type="danger"
                  size="small"
                  @click="handleDeleteSoulProfile"
                >删除文件</el-button>
              </div>
            </div>
            <div class="soul-metrics">
              <div class="metric-item">
                <span class="metric-label">性格标签</span>
                <span class="metric-value">{{ soulEditor.personality.length }}</span>
              </div>
              <div class="metric-item">
                <span class="metric-label">价值观</span>
                <span class="metric-value">{{ soulEditor.values.length }}</span>
              </div>
              <div class="metric-item">
                <span class="metric-label">文件状态</span>
                <el-tag :type="soulProfile.exists ? 'success' : 'info'" size="small">
                  {{ soulProfile.exists ? `已配置（${soulProfile.format === 'json' ? 'JSON' : 'Markdown'}）` : '未配置' }}
                </el-tag>
              </div>
            </div>
          </section>

          <section class="soul-workbench-card">
            <div class="section-label">SOUL 可视化</div>
            <div class="soul-visual-grid">
              <div class="soul-block">
                <div class="soul-block-title">背景故事</div>
                <p class="soul-block-text">{{ soulEditor.backstory || '暂无背景故事，建议补充成长经历和关键事件。' }}</p>
              </div>
              <div class="soul-block">
                <div class="soul-block-title">沟通风格</div>
                <p class="soul-block-text">{{ soulEditor.communicationStyle || '暂无沟通风格，建议描述表达偏好。' }}</p>
              </div>
              <div class="soul-block">
                <div class="soul-block-title">性格特质</div>
                <div v-if="soulEditor.personality.length" class="tag-cloud">
                  <el-tag v-for="trait in soulEditor.personality" :key="trait" size="small" class="soul-chip">{{ trait }}</el-tag>
                </div>
                <div v-else class="info-empty">暂无性格特质</div>
              </div>
              <div class="soul-block">
                <div class="soul-block-title">核心价值观</div>
                <div v-if="soulEditor.values.length" class="tag-cloud">
                  <el-tag v-for="value in soulEditor.values" :key="value" size="small" type="warning">{{ value }}</el-tag>
                </div>
                <div v-else class="info-empty">暂无核心价值观</div>
              </div>
            </div>
          </section>

          <section class="soul-workbench-card">
            <div class="section-label">编辑 SOUL</div>
            <el-form label-position="top">
              <el-form-item label="背景故事">
                <el-input
                  v-model="soulEditor.backstory"
                  type="textarea"
                  :rows="4"
                  placeholder="这个人的背景、成长路径、关键经历..."
                />
              </el-form-item>
              <el-form-item label="沟通风格">
                <el-input
                  v-model="soulEditor.communicationStyle"
                  placeholder="例如：简洁直接，先结论后理由"
                />
              </el-form-item>
              <el-form-item label="性格特质">
                <div class="soul-tag-editor">
                  <el-tag
                    v-for="(trait, index) in soulEditor.personality"
                    :key="trait"
                    closable
                    size="small"
                    class="editable-tag"
                    @close="soulEditor.personality.splice(index, 1)"
                  >{{ trait }}</el-tag>
                  <el-input
                    v-model="personalityDraft"
                    size="small"
                    placeholder="输入后回车"
                    style="width: 180px"
                    @keyup.enter="addSoulTag('personality')"
                  />
                </div>
              </el-form-item>
              <el-form-item label="核心价值观">
                <div class="soul-tag-editor">
                  <el-tag
                    v-for="(value, index) in soulEditor.values"
                    :key="value"
                    closable
                    size="small"
                    type="warning"
                    class="editable-tag"
                    @close="soulEditor.values.splice(index, 1)"
                  >{{ value }}</el-tag>
                  <el-input
                    v-model="valuesDraft"
                    size="small"
                    placeholder="输入后回车"
                    style="width: 180px"
                    @keyup.enter="addSoulTag('values')"
                  />
                </div>
              </el-form-item>
            </el-form>
            <div class="soul-editor-actions">
              <el-button @click="resetSoulEditor">重置</el-button>
              <el-button type="primary" :loading="savingSoulInline" @click="saveSoulToPerson">保存到 Person</el-button>
              <el-button :loading="savingSoulProfile" @click="saveSoulAsProfileMarkdown">另存为 SOUL 文件</el-button>
            </div>
          </section>

          <section v-if="soulProfile.exists && soulProfileContent" class="soul-workbench-card">
            <div v-if="skillSoulView.isSkill" class="skill-visual">
              <div class="section-label">Skill 结构化可视化</div>
              <div class="skill-head">
                <div class="skill-name">{{ skillSoulView.name }}</div>
                <div class="skill-desc">{{ skillSoulView.description || '暂无描述' }}</div>
              </div>
              <div class="skill-section-tags">
                <el-tag
                  v-for="section in skillSoulView.sections"
                  :key="section.key"
                  size="small"
                  effect="plain"
                >{{ section.title }}</el-tag>
              </div>
              <el-collapse v-model="skillSectionsExpanded">
                <el-collapse-item
                  v-for="section in skillSoulView.sections"
                  :key="section.key"
                  :name="section.key"
                  :title="section.title"
                >
                  <div class="skill-section-body">{{ section.body }}</div>
                </el-collapse-item>
              </el-collapse>
            </div>
            <div class="section-label">SOUL 文件内容（只读）</div>
            <el-input v-model="soulProfileContent" type="textarea" :rows="8" readonly />
          </section>
        </div>

        <!-- ── 技能 tab ─────────────────────────────────────────────── -->
        <div v-else-if="activeTab === 'skills'" class="tab-skills">
          <div class="skills-header">
            <span class="skills-count">{{ person.skills.length }} 项技能</span>
            <el-button :icon="Plus" size="small" type="primary" @click="openAddSkill">添加技能</el-button>
          </div>

          <div v-if="!person.skills.length" class="skills-empty">
            <el-empty description="还没有技能" :image-size="60" />
          </div>

          <div v-else class="skills-grid">
            <div
              v-for="skill in person.skills"
              :key="skill.id"
              class="skill-card"
            >
              <div class="skill-card-top">
                <div class="skill-meta">
                  <span class="skill-name">{{ skill.name }}</span>
                  <el-tag size="small" :type="skillTypeTagType(skill.type)" class="skill-type-tag">
                    {{ skillTypeLabel(skill.type) }}
                  </el-tag>
                </div>
                <el-button :icon="Edit" text size="small" class="skill-edit-btn" @click="openEditSkill(skill)" />
              </div>

              <!-- Proficiency ring + bar -->
              <div class="skill-proficiency">
                <div class="prof-bar-wrap">
                  <div class="prof-bar-bg">
                    <div
                      class="prof-bar-fill"
                      :style="{ width: skill.proficiency + '%', background: proficiencyColor(skill.proficiency) }"
                    />
                  </div>
                  <span class="prof-pct" :style="{ color: proficiencyColor(skill.proficiency) }">
                    {{ skill.proficiency }}%
                  </span>
                </div>
                <div class="prof-label" :style="{ color: proficiencyColor(skill.proficiency) }">
                  {{ proficiencyText(skill.proficiency) }}
                </div>
              </div>

              <p v-if="skill.description" class="skill-desc">{{ skill.description }}</p>

              <div class="skill-card-footer">
                <span class="skill-date">获得于 {{ formatDate(skill.acquiredAt) }}</span>
              </div>
            </div>
          </div>
        </div>

        <!-- ── 工具 tab ─────────────────────────────────────────────── -->
        <div v-else-if="activeTab === 'tools'" class="tab-tools">
          <div class="tools-tab-header">
            <span class="section-label" style="margin-bottom:0">已授权工具</span>
            <el-button size="small" type="primary" @click="showToolGrant = true">授权工具</el-button>
          </div>
          <div v-if="loadingTools" class="tab-loading">加载中…</div>
          <div v-else-if="!personTools.length" class="tools-empty">
            <el-empty description="暂无工具授权" :image-size="56">
              <el-button size="small" type="primary" @click="showToolGrant = true">立即授权</el-button>
            </el-empty>
          </div>
          <div v-else class="person-tool-list">
            <div v-for="tool in personTools" :key="tool.id" class="person-tool-card">
              <div class="ptc-left">
                <el-tag :type="toolTypeColor(tool.type)" size="small">{{ toolTypeLabel(tool.type) }}</el-tag>
                <div class="ptc-info">
                  <span class="ptc-name">{{ tool.name }}</span>
                  <span class="ptc-handler">{{ tool.handler }}</span>
                </div>
                <el-tag
                  v-if="hasToolConfigSchema(tool)"
                  size="small"
                  :type="hasToolAuthConfig(tool) ? 'success' : 'warning'"
                  class="ptc-config-tag"
                >{{ hasToolAuthConfig(tool) ? '已配置' : '需配置' }}</el-tag>
              </div>
              <div class="ptc-actions">
                <el-button
                  v-if="hasToolConfigSchema(tool)"
                  text size="small"
                  @click="editToolAuthConfig(tool)"
                >配置</el-button>
                <el-button text type="danger" size="small" @click="handleRevokePersonTool(tool.id)">撤销</el-button>
              </div>
            </div>
          </div>
        </div>

        <!-- ── 配置 tab ─────────────────────────────────────────────── -->
        <div v-else-if="activeTab === 'settings'" class="tab-settings">
          <EditPersonForm :person="person" @updated="refreshPerson" />
        </div>

        <!-- ── 待办 tab ─────────────────────────────────────────────── -->
        <div v-else-if="activeTab === 'todos'" class="tab-todos">
          <TodoList :person-id="person.id" />
        </div>

        <!-- ── 工作区 tab ────────────────────────────────────────────── -->
        <div v-else-if="activeTab === 'workspace'" class="tab-workspace">
          <div v-if="loadingWorkspace" style="padding:16px 0">
            <el-skeleton :rows="3" animated />
          </div>
          <template v-else>
            <!-- 工作空间目录信息 -->
            <div v-if="personCompanies.length" class="workspace-dirs">
              <div class="ws-dir-title">工作空间目录</div>
              <div v-for="info in personCompanies" :key="info.companyId" class="ws-dir-row">
                <span class="ws-dir-company">{{ info.companyName }}</span>
                <div class="ws-dir-paths">
                  <div class="ws-dir-item">
                    <span class="ws-dir-label">我的目录</span>
                    <code class="ws-dir-path">{{ info.workspacePath || '（未配置）' }}</code>
                  </div>
                  <div v-if="info.sharedWorkspacePath" class="ws-dir-item">
                    <span class="ws-dir-label">共享目录</span>
                    <!-- sharedWorkspacePath 存的是根目录，共享目录 = 根目录/share -->
                    <code class="ws-dir-path">{{ info.sharedWorkspacePath }}/share</code>
                  </div>
                </div>
              </div>
            </div>

            <!-- 项目副本列表 -->
            <div class="ws-copies-title" style="margin-top:20px">项目副本</div>
            <div v-if="!workspaceCopies.length" style="padding:16px 0">
              <el-empty description="暂无工作空间副本" :image-size="48" />
            </div>
            <div v-else class="workspace-copy-list">
              <div v-for="copy in workspaceCopies" :key="copy.id" class="workspace-copy-row">
                <div class="wc-main">
                  <div class="wc-project">{{ copy.projectName }}</div>
                  <div class="wc-company">{{ copy.companyName }}</div>
                  <code class="wc-branch">{{ copy.branch }}</code>
                </div>
                <div class="wc-meta">
                  <el-tag size="small" type="info">{{ copy.documentCount }} 个文档</el-tag>
                  <el-tag v-if="copy.changedDocumentCount > 0" size="small" type="warning">
                    {{ copy.changedDocumentCount }} 处修改
                  </el-tag>
                </div>
                <div class="wc-status">
                  <el-tag size="small" :type="copyStatusType(copy.status)">{{ copyStatusLabel(copy.status) }}</el-tag>
                </div>
                <div class="wc-time">{{ formatDateTime(copy.clonedAt) }}</div>
              </div>
            </div>
          </template>
        </div>

      </div><!-- /detail-tab-content -->
    </main>

    <!-- Loading state for right panel -->
    <main v-else-if="detailLoading" class="split-detail">
      <el-skeleton :rows="6" animated style="padding: var(--space-8)" />
    </main>

    <!-- Dialogs -->
    <CognitionEditDialog
      v-if="person"
      v-model="showCognitionEdit"
      :person="person"
      @updated="refreshPerson"
    />
    <SkillEditDialog
      v-model="showSkillEdit"
      :person-id="selectedId"
      :skill="editingSkill"
      @saved="refreshPerson"
      @deleted="refreshPerson"
    />
    <CreatePersonDialog v-model="showCreate" @created="onCreated" />

    <el-dialog
      v-model="showSoulDialog"
      title="导入 SOUL 文件"
      width="640px"
      append-to-body
      :close-on-click-modal="false"
    >
      <el-alert
        type="info"
        :closable="false"
        title="可上传或粘贴 SOUL 内容（支持 JSON、传统 Markdown、Skill 风格 Markdown）；未配置时系统会继续使用 Person 内置 SOUL 字段。"
        style="margin-bottom: 12px"
      />
      <el-form label-position="top">
        <el-form-item label="格式">
          <el-radio-group v-model="soulFormat">
            <el-radio-button label="markdown">Markdown</el-radio-button>
            <el-radio-button label="json">JSON</el-radio-button>
          </el-radio-group>
        </el-form-item>
        <el-form-item label="本地文件">
          <input type="file" accept=".md,.markdown,.json,.txt" @change="handleSoulFilePick" />
        </el-form-item>
        <el-form-item label="内容">
          <el-input
            v-model="soulContent"
            type="textarea"
            :rows="14"
            placeholder="粘贴 SOUL 文件内容（支持 JSON / Markdown）"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="showSoulDialog = false">取消</el-button>
        <el-button type="primary" :loading="savingSoulProfile" @click="handleSaveSoulProfile">保存</el-button>
      </template>
    </el-dialog>

    <!-- ── Tool grant dialog ────────────────────────────────────── -->
    <el-dialog v-model="showToolGrant" title="授权工具" width="480px" append-to-body>
      <div v-if="loadingAllTools" class="tab-loading">加载中…</div>
      <div v-else-if="!availableToolsForGrant.length" class="tab-loading">暂无可授权的工具</div>
      <div v-else class="grant-tool-list">
        <div v-for="tool in availableToolsForGrant" :key="tool.id" class="grant-tool-item">
          <div class="gti-left">
            <el-tag :type="toolTypeColor(tool.type)" size="small">{{ toolTypeLabel(tool.type) }}</el-tag>
            <div class="gti-meta">
              <span class="gti-name">{{ tool.name }}</span>
              <span class="gti-desc">{{ tool.description }}</span>
            </div>
          </div>
          <el-button
            size="small"
            :type="isToolGranted(tool.id) ? 'danger' : 'primary'"
            @click="toggleToolGrantAction(tool)"
          >{{ isToolGranted(tool.id) ? '撤销' : '授权' }}</el-button>
        </div>
      </div>
      <template #footer>
        <el-button @click="showToolGrant = false">关闭</el-button>
      </template>
    </el-dialog>

    <!-- ── Tool config dialog ───────────────────────────────────── -->
    <el-dialog
      v-model="showToolConfig"
      :title="`配置工具：${configuringTool?.name ?? ''}`"
      width="480px"
      append-to-body
      :close-on-click-modal="false"
    >
      <div v-if="configuringTool" class="tool-config-form">
        <p class="tool-config-desc">{{ configuringTool.description }}</p>
        <el-form label-position="top">
          <el-form-item
            v-for="field in toolConfigFields"
            :key="field.name"
            :label="field.label"
            :required="field.required"
          >
            <div class="field-hint">{{ field.description }}</div>
            <el-input
              v-model="configFormValues[field.name]"
              :type="field.secret ? 'password' : 'text'"
              :show-password="field.secret"
              :placeholder="field.default !== undefined ? `默认: ${field.default}` : ''"
            />
          </el-form-item>
        </el-form>
      </div>
      <template #footer>
        <el-button @click="showToolConfig = false">取消</el-button>
        <el-button type="primary" :loading="savingConfig" @click="submitToolConfig">
          {{ configGrantMode ? '授权并保存' : '保存配置' }}
        </el-button>
      </template>
    </el-dialog>

  </div><!-- /persons-split -->
</template>

<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Plus, Search, ArrowLeft, Delete, Edit, Setting, ChatDotRound } from '@element-plus/icons-vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import PersonCard from '@/components/person/PersonCard.vue'
import PersonAvatar from '@/components/person/PersonAvatar.vue'
import CreatePersonDialog from '@/components/person/CreatePersonDialog.vue'
import CognitionEditDialog from '@/components/person/CognitionEditDialog.vue'
import SkillEditDialog from '@/components/person/SkillEditDialog.vue'
import EditPersonForm from '@/components/person/EditPersonForm.vue'
import TodoList from '@/components/person/TodoList.vue'
import { usePersonsStore } from '@/stores/persons'
import { cogTypeLabel } from '@/utils/misc'
import { listPersonTools, listTools, grantToolToPerson, revokeToolFromPerson } from '@/api/tools'
import { getSoulProfile, saveSoulProfile, generateSoulProfile, deleteSoulProfile } from '@/api/persons'
import type { PersonDTO, Skill, ToolDTO, PersonToolDTO } from '@claw/shared'

const route  = useRoute()
const router = useRouter()
const store  = usePersonsStore()

// ── Mode detection ───────────────────────────────────────────────────────────
const selectedId = computed(() => route.params.id as string | undefined)

// ── Grid mode state ──────────────────────────────────────────────────────────
const showCreate  = ref(false)
const gridSearch  = ref('')
const gridFilter  = ref('all')

const filterTabs = computed(() => [
  { value: 'all',   label: '全部', count: store.list.length },
  { value: 'AI',    label: 'AI',   count: store.aiPersons.length },
  { value: 'HUMAN', label: '人类', count: store.humanPersons.length },
])

const gridFiltered = computed(() => {
  let list = store.list
  if (gridFilter.value !== 'all') list = list.filter(p => p.cognitiveType === gridFilter.value)
  if (gridSearch.value.trim()) {
    const q = gridSearch.value.trim().toLowerCase()
    list = list.filter(p =>
      p.identity.name.toLowerCase().includes(q) ||
      p.identity.role.toLowerCase().includes(q),
    )
  }
  return list
})

// ── Split mode state ─────────────────────────────────────────────────────────
const sidebarSearch  = ref('')
const sidebarFilter  = ref('all')
const detailLoading  = ref(false)
const activeTab      = ref('info')
const showCognitionEdit = ref(false)
const showSkillEdit  = ref(false)
const editingSkill   = ref<Skill | null>(null)

const sidebarFilterTabs = [
  { value: 'all',   label: '全部' },
  { value: 'AI',    label: 'AI' },
  { value: 'HUMAN', label: '人类' },
]

const sidebarFiltered = computed(() => {
  let list = store.list
  if (sidebarFilter.value !== 'all') list = list.filter(p => p.cognitiveType === sidebarFilter.value)
  if (sidebarSearch.value.trim()) {
    const q = sidebarSearch.value.trim().toLowerCase()
    list = list.filter(p =>
      p.identity.name.toLowerCase().includes(q) ||
      p.identity.role.toLowerCase().includes(q),
    )
  }
  return list
})

// 优先从 store.list 取（随 refreshAll 15s 轮询更新 activityStatus），
// 回退到 store.current（首次加载 / list 还没有时）
const person = computed(() =>
  selectedId.value
    ? (store.list.find(p => p.id === selectedId.value) ?? store.current)
    : store.current
)

const detailTabs = [
  { key: 'info',      label: '资料',    icon: '📋' },
  { key: 'soul',      label: 'SOUL',   icon: '🧠' },
  { key: 'skills',    label: '技能',    icon: '⚡' },
  { key: 'tools',     label: '工具',    icon: '🔧' },
  { key: 'settings',  label: '配置',    icon: '⚙️' },
  { key: 'todos',     label: '待办',    icon: '✅' },
  { key: 'workspace', label: '工作区',  icon: '📁' },
]

// ── Workspace tab state ──────────────────────────────────────────────────────
const workspaceCopies    = ref<import('@claw/shared').PersonalProjectCopyDTO[]>([])
const personCompanies    = ref<import('@/api/persons').PersonCompanyInfo[]>([])
const loadingWorkspace   = ref(false)

async function loadWorkspaceCopies() {
  if (!person.value) return
  loadingWorkspace.value = true
  try {
    const { getPersonWorkspaceCopies, getPersonCompanies } = await import('@/api/persons')
    const [copies, companies] = await Promise.all([
      getPersonWorkspaceCopies(person.value.id),
      getPersonCompanies(person.value.id),
    ])
    workspaceCopies.value = copies
    personCompanies.value = companies
  } finally {
    loadingWorkspace.value = false
  }
}

function copyStatusLabel(status: string) {
  return ({ active: '开发中', pr_submitted: 'PR 审核中', merged: '已合并', closed: '已关闭' } as any)[status] ?? status
}
function copyStatusType(status: string): 'success' | 'warning' | 'info' | 'danger' {
  return ({ active: 'info', pr_submitted: 'warning', merged: 'success', closed: 'info' } as any)[status] ?? 'info'
}
function formatDateTime(d: Date | string) {
  return new Date(d).toLocaleString('zh-CN')
}

// ── Tool tab state ────────────────────────────────────────────────────────────
const personTools       = ref<PersonToolDTO[]>([])
const allToolsForGrant  = ref<ToolDTO[]>([])
const loadingTools      = ref(false)
const loadingAllTools   = ref(false)
const showToolGrant     = ref(false)
const showToolConfig    = ref(false)
const configuringTool   = ref<ToolDTO | null>(null)
const configFormValues  = ref<Record<string, string>>({})
const savingConfig      = ref(false)
const configGrantMode   = ref(false)
const showSoulDialog    = ref(false)
const soulContent       = ref('')
const soulFormat        = ref<'json' | 'markdown'>('markdown')
const savingSoulProfile = ref(false)
const soulProfile       = ref<{ exists: boolean; format: 'json' | 'markdown' | null }>({ exists: false, format: null })
const soulProfileContent = ref('')
const savingSoulInline   = ref(false)
const personalityDraft   = ref('')
const valuesDraft        = ref('')
const skillSectionsExpanded = ref<string[]>([])
const soulEditor = ref({
  backstory: '',
  communicationStyle: '',
  personality: [] as string[],
  values: [] as string[],
})
type SkillSection = {
  key: string
  title: string
  body: string
}

const skillSoulView = computed(() => parseSkillSoulProfile(soulProfileContent.value))

const availableToolsForGrant = computed(() => allToolsForGrant.value.filter(t => t.enabled))

const toolConfigFields = computed(() => {
  if (!configuringTool.value) return []
  const schema = configuringTool.value.configSchema as any
  const props = schema?.properties ?? {}
  const required: string[] = schema?.required ?? []
  return Object.entries(props).map(([name, def]: [string, any]) => ({
    name,
    label: def.label ?? name,
    description: def.description ?? '',
    required: required.includes(name),
    secret: def.secret ?? false,
    default: def.default,
  }))
})

function isToolGranted(toolId: string) {
  return personTools.value.some(t => t.id === toolId)
}
function hasToolConfigSchema(tool: ToolDTO) {
  return Object.keys((tool.configSchema as any)?.properties ?? {}).length > 0
}
function hasToolAuthConfig(tool: PersonToolDTO) {
  return Object.keys(tool.authConfig ?? {}).length > 0
}
function toolTypeLabel(t: string) {
  const map: Record<string, string> = {
    execute: '执行', search: '搜索', api: 'API',
    storage: '存储', database: '数据库', communication: '通信', custom: '自定义',
  }
  return map[t] ?? t
}
function toolTypeColor(t: string): '' | 'success' | 'warning' | 'info' | 'danger' {
  const m: Record<string, '' | 'success' | 'warning' | 'info' | 'danger'> = {
    execute: 'danger', search: 'success', api: '',
    storage: 'warning', database: 'info', communication: 'success', custom: 'info',
  }
  return m[t] ?? 'info'
}

function openToolConfigDialog(tool: ToolDTO, grantMode: boolean, existing: Record<string, unknown> = {}) {
  configuringTool.value = tool
  configGrantMode.value = grantMode
  const fields = (tool.configSchema as any)?.properties ?? {}
  configFormValues.value = Object.fromEntries(
    Object.keys(fields).map(k => [k, String(existing[k] ?? '')]),
  )
  showToolConfig.value = true
}

function editToolAuthConfig(tool: PersonToolDTO) {
  openToolConfigDialog(tool, false, tool.authConfig ?? {})
}

async function loadPersonToolsTab() {
  if (!selectedId.value) return
  loadingTools.value = true
  try {
    personTools.value = await listPersonTools(selectedId.value)
  } catch {
    personTools.value = []
  } finally {
    loadingTools.value = false
  }
}

async function loadAllToolsForGrantDialog() {
  loadingAllTools.value = true
  try {
    allToolsForGrant.value = await listTools()
  } catch {
    allToolsForGrant.value = []
  } finally {
    loadingAllTools.value = false
  }
}

async function toggleToolGrantAction(tool: ToolDTO) {
  if (!selectedId.value) return
  try {
    if (isToolGranted(tool.id)) {
      await revokeToolFromPerson(selectedId.value, tool.id)
      personTools.value = personTools.value.filter(t => t.id !== tool.id)
    } else if (hasToolConfigSchema(tool)) {
      openToolConfigDialog(tool, true)
    } else {
      await grantToolToPerson(selectedId.value, tool.id)
      personTools.value = [...personTools.value, { ...tool, authConfig: {} } as PersonToolDTO]
    }
  } catch (e: any) {
    ElMessage.error(e.message)
  }
}

async function submitToolConfig() {
  if (!configuringTool.value || !selectedId.value) return
  savingConfig.value = true
  try {
    const config: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(configFormValues.value)) {
      if (v !== '') config[k] = v
    }
    await grantToolToPerson(selectedId.value, configuringTool.value.id, config)
    await loadPersonToolsTab()
    showToolConfig.value = false
    ElMessage.success(configGrantMode.value ? '授权成功' : '配置已保存')
  } catch (e: any) {
    ElMessage.error(e.message)
  } finally {
    savingConfig.value = false
  }
}

async function handleRevokePersonTool(toolId: string) {
  if (!selectedId.value) return
  try {
    await revokeToolFromPerson(selectedId.value, toolId)
    personTools.value = personTools.value.filter(t => t.id !== toolId)
  } catch (e: any) {
    ElMessage.error(e.message)
  }
}

// ── Computed person metadata ─────────────────────────────────────────────────
const statusTagType = computed(() => {
  const map: Record<string, 'success' | 'info' | 'warning'> = {
    ACTIVE: 'success',
    INACTIVE: 'info',
    PENDING_ACTIVATION: 'warning',
  }
  return map[person.value?.status ?? ''] ?? 'info'
})
const statusLabel = computed(() => {
  const map: Record<string, string> = {
    ACTIVE: '活跃',
    INACTIVE: '停用',
    PENDING_ACTIVATION: '待激活',
  }
  return map[person.value?.status ?? ''] ?? ''
})
const typeColor = computed(() => {
  const map: Record<string, string> = {
    AI: '#5E6AD2',
    HUMAN: '#0EA5E9',
    ROBOT: '#8B5CF6',
  }
  return map[person.value?.cognitiveType ?? ''] ?? '#6B7280'
})
const activityTagType = computed(() => {
  const map: Record<string, '' | 'info' | 'warning' | 'success'> = {
    idle: 'info',
    busy: 'warning',
    reflecting: 'success',
    wandering: 'warning',
    offline: '',
  }
  return map[person.value?.state.activityStatus ?? ''] ?? ''
})

const activityStatusLabel = computed(() => {
  const map: Record<string, string> = {
    idle:       '空闲',
    busy:       '执行中',
    reflecting: '反思中',
    wandering:  '游荡中',
    offline:    '离线',
  }
  return map[person.value?.state.activityStatus ?? ''] ?? person.value?.state.activityStatus ?? '离线'
})

// ── Navigation ───────────────────────────────────────────────────────────────
function selectPerson(id: string) {
  router.push(`/persons/${id}`)
}

function goChatWith(id: string) {
  router.push({ path: '/chat', query: { personId: id } })
}

async function refreshPerson() {
  if (selectedId.value) await store.fetchOne(selectedId.value)
}

async function loadSoulProfileMeta() {
  if (!selectedId.value) return
  try {
    const result = await getSoulProfile(selectedId.value)
    soulProfile.value = { exists: !!result.exists, format: result.format ?? null }
    soulProfileContent.value = result.content ?? ''
  } catch {
    soulProfile.value = { exists: false, format: null }
    soulProfileContent.value = ''
  }
}

function openSoulDialog() {
  soulContent.value = ''
  soulFormat.value = 'markdown'
  showSoulDialog.value = true
}

async function handleSoulFilePick(event: Event) {
  const target = event.target as HTMLInputElement
  const file = target.files?.[0]
  if (!file) return
  const text = await file.text()
  soulContent.value = text
  const lower = file.name.toLowerCase()
  soulFormat.value = lower.endsWith('.json') ? 'json' : 'markdown'
}

async function handleSaveSoulProfile() {
  if (!selectedId.value || !soulContent.value.trim()) return
  savingSoulProfile.value = true
  try {
    await saveSoulProfile(selectedId.value, {
      content: soulContent.value,
      format: soulFormat.value,
      sourceName: 'web-upload',
    })
    showSoulDialog.value = false
    await Promise.all([refreshPerson(), loadSoulProfileMeta()])
    ElMessage.success('SOUL 文件已保存')
  } catch (e: any) {
    ElMessage.error(e.message)
  } finally {
    savingSoulProfile.value = false
  }
}

async function handleGenerateSoulProfile() {
  if (!selectedId.value) return
  try {
    await generateSoulProfile(selectedId.value)
    await Promise.all([refreshPerson(), loadSoulProfileMeta()])
    ElMessage.success('已根据当前 Person 资料生成 SOUL 文件')
  } catch (e: any) {
    ElMessage.error(e.message)
  }
}

async function handleDeleteSoulProfile() {
  if (!selectedId.value) return
  try {
    await deleteSoulProfile(selectedId.value)
    await Promise.all([refreshPerson(), loadSoulProfileMeta()])
    ElMessage.success('SOUL 文件已删除，已回退到内置 SOUL')
  } catch (e: any) {
    ElMessage.error(e.message)
  }
}

function syncSoulEditorFromPerson() {
  const raw = person.value?.soul
  soulEditor.value = {
    backstory: raw?.backstory ?? '',
    communicationStyle: raw?.communicationStyle ?? '',
    personality: [...(raw?.personality ?? [])],
    values: [...(raw?.values ?? [])],
  }
}

function resetSoulEditor() {
  syncSoulEditorFromPerson()
  personalityDraft.value = ''
  valuesDraft.value = ''
}

function addSoulTag(type: 'personality' | 'values') {
  const draft = (type === 'personality' ? personalityDraft.value : valuesDraft.value).trim()
  if (!draft) return
  const next = draft.split(/[，,\n]/).map(v => v.trim()).filter(Boolean)
  for (const item of next) {
    if (!soulEditor.value[type].includes(item)) soulEditor.value[type].push(item)
  }
  if (type === 'personality') personalityDraft.value = ''
  else valuesDraft.value = ''
}

async function saveSoulToPerson() {
  if (!selectedId.value) return
  savingSoulInline.value = true
  try {
    await store.update(selectedId.value, {
      soul: {
        backstory: soulEditor.value.backstory || undefined,
        personality: soulEditor.value.personality,
        values: soulEditor.value.values,
        communicationStyle: soulEditor.value.communicationStyle || undefined,
      },
    })
    ElMessage.success('SOUL 已保存到 Person')
  } catch (e: any) {
    ElMessage.error(e.message)
  } finally {
    savingSoulInline.value = false
  }
}

function buildSoulMarkdown() {
  const lines = [
    '# Backstory',
    soulEditor.value.backstory || '暂无',
    '',
    '# Personality',
    ...(soulEditor.value.personality.length ? soulEditor.value.personality.map(v => `- ${v}`) : ['- 暂无']),
    '',
    '# Values',
    ...(soulEditor.value.values.length ? soulEditor.value.values.map(v => `- ${v}`) : ['- 暂无']),
    '',
    '# Communication Style',
    soulEditor.value.communicationStyle || '暂无',
    '',
  ]
  return lines.join('\n')
}

function parseSkillSoulProfile(content: string): {
  isSkill: boolean
  name: string
  description: string
  sections: SkillSection[]
} {
  if (!content.trim()) return { isSkill: false, name: '', description: '', sections: [] }
  const { meta, body } = extractFrontMatter(content)
  const sections = extractMarkdownSections(body)
  const isSkill =
    !!meta.name ||
    !!meta.description ||
    sections.some(s => /使用说明|角色扮演规则|回答工作流|核心心智模型|决策启发式|表达dna|身份卡/i.test(s.title))

  if (!isSkill) return { isSkill: false, name: '', description: '', sections: [] }
  return {
    isSkill: true,
    name: meta.name || sections[0]?.title || '未命名 Skill',
    description: meta.description || '',
    sections,
  }
}

function extractFrontMatter(content: string): { meta: Record<string, string>; body: string } {
  const matched = content.match(/^---\n([\s\S]*?)\n---\n?/)
  if (!matched) return { meta: {}, body: content }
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
  return { meta, body: content.slice(matched[0].length) }
}

function extractMarkdownSections(body: string): SkillSection[] {
  const sections: SkillSection[] = []
  const regex = /(?:^|\n)#{2,3}\s*([^\n#]+)\n([\s\S]*?)(?=\n#{2,3}\s|$)/g
  let match: RegExpExecArray | null = regex.exec(body)
  while (match) {
    const title = match[1].trim()
    const sectionBody = match[2].trim()
    if (sectionBody) {
      sections.push({
        key: `${title}-${sections.length}`,
        title,
        body: sectionBody,
      })
    }
    match = regex.exec(body)
  }
  return sections
}

async function saveSoulAsProfileMarkdown() {
  if (!selectedId.value) return
  savingSoulProfile.value = true
  try {
    await saveSoulProfile(selectedId.value, {
      content: buildSoulMarkdown(),
      format: 'markdown',
      sourceName: 'visual-editor',
    })
    await Promise.all([refreshPerson(), loadSoulProfileMeta()])
    ElMessage.success('SOUL 文件已保存')
  } catch (e: any) {
    ElMessage.error(e.message)
  } finally {
    savingSoulProfile.value = false
  }
}

async function handleDelete() {
  await ElMessageBox.confirm(
    `确定删除 ${person.value?.identity.name}？此操作不可撤销。`,
    '删除 Person',
    { type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消' },
  )
  await store.remove(selectedId.value!)
  router.push('/persons')
}

function onCreated(p: PersonDTO) {
  showCreate.value = false
  router.push(`/persons/${p.id}`)
}

// ── Skills ───────────────────────────────────────────────────────────────────
function openAddSkill() {
  editingSkill.value = null
  showSkillEdit.value = true
}
function openEditSkill(skill: Skill) {
  editingSkill.value = skill
  showSkillEdit.value = true
}

function proficiencyColor(p: number) {
  if (p >= 80) return '#22C55E'
  if (p >= 60) return '#5E6AD2'
  if (p >= 40) return '#F59E0B'
  return '#EF4444'
}
function proficiencyText(p: number) {
  if (p >= 80) return '专家级'
  if (p >= 60) return '熟练'
  if (p >= 40) return '入门'
  return '初学'
}

const skillTypeLabel = (type: string) =>
  ({ TECHNICAL: '技术', SOFT: '软技能', DOMAIN: '领域', TOOL: '工具',
     technical: '技术', domain: '领域', communication: '沟通', management: '管理', creative: '创意' })[type] ?? type

const skillTypeTagType = (type: string) =>
  ({ TECHNICAL: '', SOFT: 'success', DOMAIN: 'warning', TOOL: 'info',
     technical: '', domain: 'warning', communication: 'success', management: 'danger', creative: 'info' })[type] ?? ''

function formatDate(date: Date | string) {
  return new Date(date).toLocaleDateString('zh-CN', { year: 'numeric', month: 'short', day: 'numeric' })
}

// ── Watch route param to load person ─────────────────────────────────────────
watch(selectedId, async (id) => {
  if (!id) return
  detailLoading.value = true
  personTools.value = []
  try {
    await store.fetchOne(id)
    await loadSoulProfileMeta()
    activeTab.value = 'info'
  } finally {
    detailLoading.value = false
  }
}, { immediate: true })

watch(activeTab, (tab) => {
  if (tab === 'tools') loadPersonToolsTab()
  if (tab === 'workspace') loadWorkspaceCopies()
})

watch(showToolGrant, (v) => {
  if (v) loadAllToolsForGrantDialog()
})

watch(person, () => {
  syncSoulEditorFromPerson()
}, { immediate: true })

watch(skillSoulView, (next) => {
  skillSectionsExpanded.value = next.isSkill ? next.sections.slice(0, 2).map(s => s.key) : []
}, { immediate: true })

// ── Activity status polling (refreshes every 15s to reflect Worker Engine changes) ─
let pollTimer: ReturnType<typeof setInterval> | null = null

onMounted(() => {
  store.fetchAll()
  // Silently poll every 15s to reflect Worker Engine activity status changes
  pollTimer = setInterval(() => store.refreshAll(), 15_000)
})

onUnmounted(() => {
  if (pollTimer) { clearInterval(pollTimer); pollTimer = null }
})
</script>

<style scoped>
/* ══ GRID MODE ══════════════════════════════════════════════════════════════ */
.persons-view {
  padding: var(--space-8);
  max-width: 1200px;
  margin: 0 auto;
}

.filter-bar {
  display: flex;
  align-items: center;
  gap: var(--space-4);
  margin-bottom: var(--space-6);
  flex-wrap: wrap;
}

.filter-tabs {
  display: flex;
  gap: var(--space-1);
  background: var(--color-border-light);
  padding: 3px;
  border-radius: var(--radius-md);
}
.filter-tab {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  padding: 5px 12px;
  border: none;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--color-text-secondary);
  font-size: 13px;
  cursor: pointer;
  transition: all var(--transition-fast);
}
.filter-tab:hover  { color: var(--color-text-primary); }
.filter-tab.active { background: var(--color-bg-surface); color: var(--color-text-primary); font-weight: 500; box-shadow: var(--shadow-sm); }
.tab-count {
  font-size: 11px;
  background: var(--color-border);
  border-radius: var(--radius-full);
  padding: 1px 6px;
  color: var(--color-text-secondary);
}
.filter-tab.active .tab-count { background: var(--color-primary-bg); color: var(--color-primary); }

.persons-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: var(--space-4);
}
.grid-skeleton {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: var(--space-4);
}
.skeleton-card { border-radius: var(--radius-md); }
.empty-state {
  background: var(--color-bg-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  padding: var(--space-12);
  text-align: center;
}

/* ══ SPLIT MODE ════════════════════════════════════════════════════════════ */
.persons-split {
  display: flex;
  height: 100vh;
  overflow: hidden;
}

/* ── Left sidebar ────────────────────────────────────────────────────────── */
.split-sidebar {
  width: 240px;
  flex-shrink: 0;
  background: var(--color-bg-surface);
  border-right: 1px solid var(--color-border);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.split-sidebar-top {
  padding: var(--space-3);
  border-bottom: 1px solid var(--color-border);
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.sidebar-filter-row {
  display: flex;
  gap: 2px;
}
.sf-tab {
  flex: 1;
  padding: 3px 0;
  border: none;
  background: transparent;
  font-size: 11px;
  color: var(--color-text-tertiary);
  cursor: pointer;
  border-radius: var(--radius-sm);
  transition: all var(--transition-fast);
  text-align: center;
}
.sf-tab:hover  { color: var(--color-text-primary); background: var(--color-bg-hover); }
.sf-tab.active { color: var(--color-primary); background: var(--color-primary-bg); font-weight: 600; }

.sidebar-person-list {
  flex: 1;
  overflow-y: auto;
  padding: var(--space-1) 0;
}

.sidebar-person-item {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  padding: 8px var(--space-3);
  cursor: pointer;
  transition: background var(--transition-fast);
  position: relative;
}
.sidebar-person-item:hover { background: var(--color-bg-hover); }
.sidebar-person-item.active {
  background: var(--color-primary-bg);
}
.sidebar-person-item.active .sp-name { color: var(--color-primary); }

.sp-avatar { flex-shrink: 0; }
.sp-info { flex: 1; min-width: 0; }
.sp-name {
  font-size: 13px;
  font-weight: 500;
  color: var(--color-text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sp-role {
  font-size: 11px;
  color: var(--color-text-tertiary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sp-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex-shrink: 0;
  background: var(--color-border);
}
.sp-dot.idle       { background: #22C55E; }
.sp-dot.busy       { background: #F59E0B; animation: sp-pulse 1.4s ease-in-out infinite; }
.sp-dot.reflecting { background: #8B5CF6; animation: sp-pulse 1.4s ease-in-out infinite; }
.sp-dot.offline    { background: #D1D5DB; }

@keyframes sp-pulse {
  0%, 100% { opacity: 1; }
  50%       { opacity: 0.4; }
}

.split-sidebar-bottom {
  border-top: 1px solid var(--color-border);
  padding: var(--space-2) var(--space-3);
  display: flex;
  gap: var(--space-1);
  flex-shrink: 0;
}

/* ── Right detail ────────────────────────────────────────────────────────── */
.split-detail {
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  min-width: 0;
}

/* Person header */
.detail-hero {
  display: flex;
  align-items: center;
  gap: var(--space-4);
  padding: var(--space-5) var(--space-8);
  background: var(--color-bg-surface);
  border-bottom: 1px solid var(--color-border);
  flex-shrink: 0;
}
.hero-body { flex: 1; min-width: 0; }
.hero-name {
  font-size: 20px;
  font-weight: 700;
  color: var(--color-text-primary);
  line-height: 1.2;
}
.hero-role {
  font-size: 13px;
  color: var(--color-text-secondary);
  margin-top: 2px;
}
.hero-tags {
  display: flex;
  gap: var(--space-2);
  margin-top: var(--space-2);
  flex-wrap: wrap;
}
.type-tag-chip { color: white !important; border: none !important; font-weight: 600; }
.hero-actions { display: flex; align-items: center; gap: var(--space-2); flex-shrink: 0; }

/* Tabs bar */
.detail-tabs-bar {
  display: flex;
  border-bottom: 1px solid var(--color-border);
  background: var(--color-bg-surface);
  padding: 0 var(--space-8);
  flex-shrink: 0;
}
.detail-tab {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-3) var(--space-4);
  border: none;
  background: transparent;
  font-size: 13px;
  color: var(--color-text-secondary);
  cursor: pointer;
  border-bottom: 2px solid transparent;
  transition: all var(--transition-fast);
  white-space: nowrap;
}
.detail-tab:hover { color: var(--color-text-primary); }
.detail-tab.active {
  color: var(--color-primary);
  border-bottom-color: var(--color-primary);
  font-weight: 500;
}
.tab-icon { font-size: 14px; }

/* Tab content */
.detail-tab-content {
  flex: 1;
  overflow-y: auto;
  padding: var(--space-6) var(--space-8);
}

/* ── Tab: 资料 ───────────────────────────────────────────────────────────── */
.tab-info { max-width: 680px; }
.tab-soul { max-width: 920px; display: flex; flex-direction: column; gap: var(--space-4); }

.info-section {
  margin-bottom: var(--space-8);
}

.section-label {
  font-size: 11px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.7px;
  color: var(--color-text-tertiary);
  margin-bottom: var(--space-4);
  display: flex;
  align-items: center;
  gap: var(--space-2);
}
.soul-actions {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}
.soul-file-status {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  flex-wrap: wrap;
}

.info-row {
  display: grid;
  grid-template-columns: 100px 1fr;
  gap: var(--space-3);
  margin-bottom: var(--space-3);
  align-items: start;
}
.info-key {
  font-size: 12px;
  color: var(--color-text-tertiary);
  padding-top: 2px;
  white-space: nowrap;
}
.info-val {
  font-size: 13px;
  color: var(--color-text-primary);
  line-height: 1.6;
  margin: 0;
}
.info-val.mono { font-family: var(--font-mono, monospace); font-size: 12px; }
.backstory { color: var(--color-text-secondary); font-style: italic; }

.tag-cloud { display: flex; flex-wrap: wrap; gap: 5px; }
.soul-chip {
  background: var(--color-border-light) !important;
  border-color: transparent !important;
  color: var(--color-text-secondary) !important;
}

.info-empty {
  font-size: 13px;
  color: var(--color-text-tertiary);
  display: flex;
  align-items: center;
  gap: var(--space-2);
}

.soul-workbench-card {
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-bg-surface);
  padding: var(--space-4);
}
.soul-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-3);
  margin-bottom: var(--space-3);
}
.soul-head h3 { margin: 0; font-size: 16px; color: var(--color-text-primary); }
.soul-head p { margin: 4px 0 0; font-size: 12px; color: var(--color-text-secondary); }
.soul-metrics {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
  gap: var(--space-3);
}
.metric-item {
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  padding: var(--space-3);
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.metric-label { font-size: 12px; color: var(--color-text-tertiary); }
.metric-value { font-size: 20px; font-weight: 700; color: var(--color-text-primary); line-height: 1; }
.soul-visual-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-3);
}
.soul-block {
  border: 1px dashed var(--color-border);
  border-radius: var(--radius-sm);
  padding: var(--space-3);
  min-height: 120px;
}
.soul-block-title { font-size: 12px; font-weight: 600; color: var(--color-text-secondary); margin-bottom: var(--space-2); }
.soul-block-text { margin: 0; font-size: 13px; color: var(--color-text-primary); line-height: 1.6; white-space: pre-wrap; }
.soul-tag-editor { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.editable-tag { cursor: default; }
.soul-editor-actions { display: flex; gap: var(--space-2); justify-content: flex-end; }
.skill-visual {
  margin-bottom: var(--space-4);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  padding: var(--space-3);
  background: var(--color-bg-subtle, #fafafa);
}
.skill-head {
  margin-bottom: var(--space-3);
}
.skill-name {
  font-size: 15px;
  font-weight: 700;
  color: var(--color-text-primary);
}
.skill-desc {
  margin-top: 4px;
  font-size: 12px;
  color: var(--color-text-secondary);
  white-space: pre-wrap;
}
.skill-section-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: var(--space-3);
}
.skill-section-body {
  font-size: 12px;
  line-height: 1.7;
  color: var(--color-text-primary);
  white-space: pre-wrap;
}

@media (max-width: 900px) {
  .soul-visual-grid { grid-template-columns: 1fr; }
}

/* ── Tab: 技能 ───────────────────────────────────────────────────────────── */
.tab-skills { max-width: 900px; }

.skills-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: var(--space-5);
}
.skills-count {
  font-size: 13px;
  color: var(--color-text-secondary);
}

.skills-empty {
  text-align: center;
  padding: var(--space-10) 0;
}

.skills-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
  gap: var(--space-4);
}

.skill-card {
  background: var(--color-bg-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  padding: var(--space-4);
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  transition: box-shadow var(--transition-fast), border-color var(--transition-fast);
}
.skill-card:hover {
  box-shadow: var(--shadow-sm);
  border-color: var(--color-border-hover, #d1d5db);
}

.skill-card-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
}
.skill-meta {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-width: 0;
  flex: 1;
}
.skill-name {
  font-size: 14px;
  font-weight: 600;
  color: var(--color-text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.skill-type-tag { font-size: 11px !important; flex-shrink: 0; }
.skill-edit-btn { flex-shrink: 0; opacity: 0; transition: opacity var(--transition-fast); }
.skill-card:hover .skill-edit-btn { opacity: 1; }

.skill-proficiency { display: flex; flex-direction: column; gap: 4px; }
.prof-bar-wrap { display: flex; align-items: center; gap: var(--space-2); }
.prof-bar-bg {
  flex: 1;
  height: 6px;
  background: var(--color-border-light);
  border-radius: var(--radius-full);
  overflow: hidden;
}
.prof-bar-fill {
  height: 100%;
  border-radius: var(--radius-full);
  transition: width 0.4s ease;
}
.prof-pct {
  font-size: 12px;
  font-weight: 600;
  width: 34px;
  text-align: right;
  flex-shrink: 0;
}
.prof-label {
  font-size: 11px;
  font-weight: 500;
  text-align: right;
}

.skill-desc {
  font-size: 12px;
  color: var(--color-text-secondary);
  line-height: 1.5;
  margin: 0;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.skill-card-footer {
  margin-top: auto;
}
.skill-date {
  font-size: 11px;
  color: var(--color-text-tertiary);
}

/* ── Tab: 配置 ───────────────────────────────────────────────────────────── */
.tab-settings { max-width: 560px; }

/* ── Tab: 待办 ───────────────────────────────────────────────────────────── */
.tab-todos { height: 100%; }

/* ── Tab: 工具 ───────────────────────────────────────────────────────────── */
.tab-tools { max-width: 680px; }
.tools-tab-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: var(--space-5);
}
.tab-loading {
  font-size: 13px;
  color: var(--color-text-tertiary);
  padding: var(--space-4) 0;
}
.tools-empty { padding: var(--space-6) 0; text-align: center; }
.person-tool-list { display: flex; flex-direction: column; gap: var(--space-3); }
.person-tool-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: var(--space-3) var(--space-4);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-bg-surface);
  gap: var(--space-3);
}
.ptc-left { display: flex; align-items: center; gap: var(--space-2); flex: 1; flex-wrap: wrap; }
.ptc-info { display: flex; flex-direction: column; gap: 1px; }
.ptc-name { font-size: 13px; font-weight: 500; color: var(--color-text-primary); }
.ptc-handler { font-size: 11px; color: var(--color-text-tertiary); font-family: monospace; }
.ptc-config-tag { font-size: 10px !important; }
.ptc-actions { display: flex; gap: 2px; flex-shrink: 0; }

/* Grant dialog */
.grant-tool-list { display: flex; flex-direction: column; gap: var(--space-2); max-height: 420px; overflow-y: auto; }
.grant-tool-item {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  padding: var(--space-3);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  gap: var(--space-3);
}
.gti-left { display: flex; align-items: flex-start; gap: var(--space-2); flex: 1; }
.gti-meta { display: flex; flex-direction: column; gap: 2px; flex: 1; }
.gti-name { font-size: 13px; font-weight: 500; }
.gti-desc { font-size: 11px; color: var(--color-text-tertiary); line-height: 1.4; }

/* Config dialog */
.tool-config-form { display: flex; flex-direction: column; gap: var(--space-3); }
.tool-config-desc {
  font-size: 12px;
  color: var(--color-text-secondary);
  background: var(--color-bg-subtle, #f5f5f5);
  padding: var(--space-3);
  border-radius: var(--radius-sm);
  margin: 0;
  line-height: 1.6;
}
.field-hint { font-size: 11px; color: var(--color-text-tertiary); margin-bottom: 4px; line-height: 1.4; }

/* ── Workspace tab ─────────────────────────────────────────────────────────── */
.tab-workspace { padding: var(--space-2) 0; }

.workspace-dirs {
  background: var(--color-bg-secondary);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  padding: 12px 16px;
  margin-bottom: 8px;
}
.ws-dir-title, .ws-copies-title {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.05em;
  color: var(--color-text-tertiary);
  text-transform: uppercase;
  margin-bottom: 10px;
}
.ws-dir-row {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 6px 0;
  border-bottom: 1px solid var(--color-border-light);
}
.ws-dir-row:last-child { border-bottom: none; }
.ws-dir-company { font-size: 13px; font-weight: 500; color: var(--color-text-primary); min-width: 100px; flex-shrink: 0; padding-top: 2px; }
.ws-dir-paths { flex: 1; display: flex; flex-direction: column; gap: 4px; }
.ws-dir-item { display: flex; align-items: center; gap: 8px; }
.ws-dir-label { font-size: 11px; color: var(--color-text-tertiary); min-width: 56px; }
.ws-dir-path { font-size: 12px; font-family: monospace; color: var(--color-text-secondary); background: var(--color-border-light); padding: 2px 6px; border-radius: 3px; }

.workspace-copy-list { display: flex; flex-direction: column; gap: 4px; }
.workspace-copy-row {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-3) var(--space-4);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  transition: background var(--transition-fast);
}
.workspace-copy-row:hover { background: var(--color-border-light); }
.wc-main { flex: 1; min-width: 0; }
.wc-project { font-size: 14px; font-weight: 500; color: var(--color-text-primary); }
.wc-company { font-size: 12px; color: var(--color-text-tertiary); }
.wc-branch { font-size: 11px; font-family: monospace; color: var(--color-text-secondary); background: var(--color-border-light); padding: 1px 5px; border-radius: 3px; margin-top: 2px; display: inline-block; }
.wc-meta { display: flex; gap: var(--space-2); flex-shrink: 0; }
.wc-status { flex-shrink: 0; }
.wc-time { font-size: 12px; color: var(--color-text-tertiary); flex-shrink: 0; }
</style>
