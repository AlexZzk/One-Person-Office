<template>
  <div class="company-detail" v-if="company">
    <!-- Header bar -->
    <div class="detail-header">
      <div class="header-left">
        <el-button :icon="ArrowLeft" text @click="router.back()">返回</el-button>
        <div class="breadcrumb">
          <span class="breadcrumb-link" @click="router.push('/companies')">公司</span>
          <span class="breadcrumb-sep">/</span>
          <span>{{ company.name }}</span>
        </div>
      </div>
      <div class="header-actions">
        <el-button :icon="Delete" text type="danger" @click="handleDelete">删除公司</el-button>
      </div>
    </div>

    <!-- UX 重排: 去左右分栏 — 左侧静态信息压缩为顶部 hero 卡, 全宽工作区留给 tabs.
         元数据(创建/更新时间)移入编辑 dialog 场景, 不再常驻占位。 -->
    <div class="company-hero card">
      <div class="company-logo-xl">
        <img v-if="company.logoUrl" :src="company.logoUrl" :alt="company.name" class="logo-img" />
        <el-icon v-else class="logo-placeholder"><OfficeBuilding /></el-icon>
      </div>
      <div class="hero-info">
        <div class="hero-title-row">
          <h2 class="hero-name">{{ company.name }}</h2>
          <el-tag :type="company.status === 'ACTIVE' ? 'success' : 'info'" size="small">
            {{ company.status === 'ACTIVE' ? '运营中' : '停用' }}
          </el-tag>
          <el-tag size="small" type="info">
            <el-icon style="margin-right: 3px;"><User /></el-icon>
            {{ company.memberCount }} 人
          </el-tag>
          <span v-if="company.industry" class="hero-industry">{{ company.industry }}</span>
        </div>
        <p v-if="company.description" class="company-desc hero-desc">{{ company.description }}</p>
        <div v-if="company.members?.length" class="comp-role-summary">
          <span v-for="r in memberRoleBreakdown" :key="r.role" class="comp-role-chip" :class="r.role">
            {{ r.label }} × {{ r.count }}
          </span>
        </div>
      </div>
      <div class="hero-actions">
        <el-button size="small" type="primary" plain
          @click="$router.push(`/companies/${company.id}/office`)">🏢 虚拟办公室</el-button>
        <el-button size="small" :icon="Edit" @click="showEdit = true">编辑</el-button>
      </div>
    </div>

    <div class="detail-layout">
      <main class="main-content">
        <!-- Tab bar -->
        <div class="tab-bar">
          <button
            v-for="t in mainTabs"
            :key="t.key"
            class="tab-btn"
            :class="{ active: activeMainTab === t.key }"
            @click="activeMainTab = t.key"
          >{{ t.label }}</button>
        </div>

        <!-- ── 看板 tab ────────────────────────────────────────────────── -->
        <CompanyDashboardTab
          v-if="activeMainTab === 'dashboard'"
          :data="dashboardData"
          :loading="dashboardLoading"
          :refreshing="dashboardRefreshing"
          :last-fetched-at="dashboardLastFetchedAt"
          @refresh="loadDashboard(true)"
          @retry-todo="handleRetryBlockedTodo"
        />

        <!-- ── 成员 tab ────────────────────────────────────────────────── -->
        <div v-else-if="activeMainTab === 'members'">
          <div class="section-header">
            <h3 class="section-title">成员列表</h3>
            <div class="section-actions">
              <el-button
                size="small"
                :icon="ChatDotRound"
                :loading="openingGroupChat"
                @click="handleOpenGroupChat"
              >
                进入群聊
              </el-button>
              <el-button type="primary" size="small" :icon="Plus" @click="showAddMember = true">
                添加成员
              </el-button>
            </div>
          </div>

          <div v-if="!company.members?.length" class="empty-members">
            <el-empty description="暂无成员，点击「添加成员」将 Person 加入公司" :image-size="60" />
          </div>

          <div v-else class="members-list">
            <div v-for="member in company.members" :key="member.id" class="member-row">
              <div class="member-identity">
                <div class="member-avatar" :style="{ background: typeColor(member.person.cognitiveType) + '20' }">
                  <span class="member-avatar-text" :style="{ color: typeColor(member.person.cognitiveType) }">
                    {{ member.person.name.charAt(0).toUpperCase() }}
                  </span>
                </div>
                <div class="member-info">
                  <div class="member-name">
                    {{ member.person.name }}
                    <el-tag v-if="member.title" size="small" class="member-title-tag">{{ member.title }}</el-tag>
                  </div>
                  <div class="member-sub">{{ member.person.role }}</div>
                </div>
              </div>
              <div class="member-tags">
                <el-tag :color="typeColor(member.person.cognitiveType)" size="small" class="type-tag">
                  {{ member.person.cognitiveType }}
                </el-tag>
                <el-tag :type="roleTagType(member.role)" size="small">{{ roleLabel(member.role) }}</el-tag>
              </div>
              <div class="member-status">
                <div class="status-dot" :class="activityClass(member.person.activityStatus, member.person.isOnline)" />
                <span :style="{ color: activityColor(member.person.activityStatus, member.person.isOnline) }">
                  {{ activityLabel(member.person.activityStatus) }}
                </span>
              </div>
              <div class="member-actions">
                <el-button text size="small" :icon="Position" @click="router.push(`/persons/${member.personId}`)" title="查看 Person 详情" />
                <el-button text size="small" type="danger" :icon="Close" @click="handleRemoveMember(member.id, member.person.name)" title="移除成员" />
              </div>
            </div>
          </div>
        </div>

        <!-- ── 工作空间 tab ─────────────────────────────────────────────── -->
        <div v-else-if="activeMainTab === 'workspace'">
          <!-- 工作空间目录配置 -->
          <div class="workspace-config-card">
            <div class="ws-config-row">
              <span class="ws-label">工作空间根目录：</span>
              <code class="ws-path">{{ company.sharedWorkspacePath || '（未配置）' }}</code>
              <div class="ws-actions">
                <el-button size="small" text type="primary" @click="openWorkspaceConfig">配置</el-button>
                <el-button size="small" text type="warning" @click="openReviewPolicyConfig">审核规则</el-button>
                <el-button size="small" text type="success" :loading="initingWorkspace" @click="handleInitWorkspace">初始化目录</el-button>
              </div>
            </div>
            <div v-if="company.sharedWorkspacePath" class="ws-derived-paths">
              <div class="ws-derived-item">
                <span class="ws-derived-label">共享空间</span>
                <code class="ws-derived-path">{{ company.sharedWorkspacePath }}/share</code>
              </div>
              <div class="ws-derived-item">
                <span class="ws-derived-label">员工空间</span>
                <code class="ws-derived-path">{{ company.sharedWorkspacePath }}/worker/{personId}</code>
              </div>
            </div>
          </div>

          <!-- 项目列表头部 -->
          <div class="section-header" style="margin-top: 16px">
            <h3 class="section-title">项目列表</h3>
            <div style="display:flex;gap:8px;align-items:center">
              <!-- M4.4: 档案搜索 -->
              <el-input
                v-model="archiveSearchKeyword"
                size="small"
                placeholder="搜索项目 / 聊天 / 消息..."
                style="width: 240px"
                clearable
                @keyup.enter="runArchiveSearch"
                @clear="archiveSearchHits = []"
              />
              <el-button size="small" :loading="archiveSearching" @click="runArchiveSearch">搜索</el-button>
              <!-- M4.3: status filter -->
              <el-radio-group v-model="projectStatusFilter" size="small" @change="loadProjects">
                <el-radio-button label="active">进行中</el-radio-button>
                <el-radio-button label="archived">已归档</el-radio-button>
              </el-radio-group>
              <el-button type="primary" size="small" :icon="Plus" @click="showCreateProject = true">
                新建项目
              </el-button>
            </div>
          </div>

          <!-- M4.4: 搜索命中列表 -->
          <div v-if="archiveSearchHits.length" class="archive-hits">
            <div class="archive-hits-head">
              搜索到 {{ archiveSearchHits.length }} 条 “{{ archiveSearchKeyword }}”
              <el-button size="small" text @click="archiveSearchHits = []">清除</el-button>
            </div>
            <div v-for="hit in archiveSearchHits" :key="`${hit.kind}:${hit.id}`" class="archive-hit-row">
              <el-tag size="small" :type="hit.kind === 'project' ? 'success' : hit.kind === 'chat' ? 'primary' : 'info'">
                {{ hit.kind === 'project' ? '项目' : hit.kind === 'chat' ? '聊天' : '消息' }}
              </el-tag>
              <span class="hit-title">{{ hit.title }}</span>
              <span class="hit-snippet">{{ hit.snippet }}</span>
            </div>
          </div>

          <div v-if="loadingProjects" style="padding: 24px 0">
            <el-skeleton :rows="3" animated />
          </div>
          <div v-else-if="!projects.length" class="empty-members">
            <el-empty :description="projectStatusFilter === 'archived' ? '暂无已归档项目' : '暂无项目，点击「新建项目」创建第一个'" :image-size="60" />
          </div>
          <div v-else class="projects-list">
            <div v-for="proj in projects" :key="proj.id" class="project-row">
              <div class="project-info">
                <div class="project-name">{{ proj.name }}</div>
                <div v-if="proj.description" class="project-desc">{{ proj.description }}</div>
              </div>
              <div class="project-meta">
                <el-tag size="small" type="info">{{ proj.documentCount }} 个文档</el-tag>
                <el-tag size="small" :type="proj.status === 'active' ? 'success' : 'info'">
                  {{ proj.status === 'active' ? '进行中' : '已归档' }}
                </el-tag>
              </div>
              <div class="project-actions">
                <el-button size="small" text type="primary" @click="openProject(proj)">打开</el-button>
                <!-- M4.3: 归档详情 -->
                <el-button size="small" text type="info" @click="openArchiveDetail(proj)">档案</el-button>
                <el-button size="small" text type="danger" @click="handleDeleteProject(proj)">删除</el-button>
              </div>
            </div>
          </div>
        </div>

        <!-- ── M5.3 代码 / 资源仓 tab ───────────────────────────────────── -->
        <div v-else-if="activeMainTab === 'repos'">
          <div class="section-header" style="margin-top: 16px">
            <div>
              <h3 class="section-title">代码 / 资源仓</h3>
              <p class="section-hint">
                公司级仓库池。可被多个项目复用。
                <strong>标准库</strong> = 跨项目复用的基线；<strong>项目仓</strong> = 业务代码；
                <strong>归档仓</strong> = 项目创建时自动配套，存非代码归档物（需求 / 合同 / 验收报告等）。
              </p>
            </div>
            <el-button type="primary" size="small" :icon="Plus" @click="openCreateRepo">新建仓</el-button>
          </div>

          <div v-if="loadingCodeRepos" style="padding: 24px 0">
            <el-skeleton :rows="3" animated />
          </div>
          <div v-else-if="!codeRepos.length" class="empty-members">
            <el-empty description="暂无仓，点击「新建仓」创建第一个" :image-size="60" />
          </div>
          <div v-else class="repo-list">
            <div v-for="r in codeRepos" :key="r.id" class="repo-row">
              <div class="repo-info">
                <div class="repo-name-line">
                  <span class="repo-name">{{ r.name }}</span>
                  <el-tag size="small" :type="repoKindType(r.kind)">{{ repoKindLabel(r.kind) }}</el-tag>
                  <el-tag size="small" :type="r.status === 'active' ? 'success' : 'info'">
                    {{ r.status === 'active' ? '活跃' : '已归档' }}
                  </el-tag>
                </div>
                <div v-if="r.description" class="repo-desc">{{ r.description }}</div>
                <div class="repo-meta">
                  <code class="repo-path">{{ r.bareRepoPath }}</code>
                  · 默认分支 <code>{{ r.defaultBranch }}</code>
                </div>
              </div>
              <div class="repo-actions">
                <el-button v-if="r.kind !== 'archive'" size="small" text type="danger" @click="handleDeleteRepo(r)">删除</el-button>
                <el-tag v-else size="small" effect="plain" type="info">系统专属</el-tag>
              </div>
            </div>
          </div>
        </div>

        <!-- ── M5.3 Phase 3 需求 tab ──────────────────────────────────────── -->
        <div v-else-if="activeMainTab === 'requirements'">
          <div class="section-header" style="margin-top: 16px">
            <div>
              <h3 class="section-title">需求</h3>
              <p class="section-hint">
                跨项目视图。需求是工作的最小业务单元；可归属某个项目，也可作为 standalone（无项目）。
                按状态分组，可关联到具体代码仓和负责人。
              </p>
            </div>
            <el-button type="primary" size="small" :icon="Plus" @click="openCreateRequirement(null)">
              新建需求
            </el-button>
          </div>

          <div class="req-filters">
            <el-select v-model="reqFilter.status" placeholder="状态：全部" clearable size="small" style="width: 140px"
              @change="loadRequirements">
              <el-option v-for="s in REQUIREMENT_STATUSES" :key="s" :value="s" :label="REQUIREMENT_STATUS_META[s].label" />
            </el-select>
            <el-select v-model="reqFilter.projectId" placeholder="项目：全部" clearable size="small" style="width: 200px"
              @change="loadRequirements">
              <el-option value="null" label="（仅 standalone）" />
              <el-option v-for="p in projects" :key="p.id" :value="p.id" :label="p.name" />
            </el-select>
            <el-select v-model="reqFilter.assigneePersonId" placeholder="负责人：全部" clearable size="small" filterable
              style="width: 180px" @change="loadRequirements">
              <el-option v-for="m in company?.members ?? []" :key="m.personId" :value="m.personId" :label="m.person.name" />
            </el-select>
          </div>

          <div v-if="loadingRequirements" style="padding: 24px 0">
            <el-skeleton :rows="3" animated />
          </div>
          <div v-else-if="!requirements.length" class="empty-members">
            <el-empty description="暂无需求，点击「新建需求」创建第一个" :image-size="60" />
          </div>
          <div v-else class="req-groups">
            <div v-for="grp in requirementGroups" :key="grp.status" class="req-group">
              <div class="req-group-head">
                <el-tag size="small" :type="REQUIREMENT_STATUS_META[grp.status].type">
                  {{ REQUIREMENT_STATUS_META[grp.status].label }}
                </el-tag>
                <span class="req-group-count">{{ grp.items.length }}</span>
              </div>
              <div class="req-rows">
                <div v-for="r in grp.items" :key="r.id" class="req-row" @click="openEditRequirement(r)">
                  <div class="req-row-main">
                    <span class="req-title">{{ r.title }}</span>
                    <span v-if="r.projectId" class="req-project">
                      · {{ projectNameOf(r.projectId) }}
                    </span>
                    <el-tag v-else size="small" effect="plain" type="info" class="req-standalone-tag">standalone</el-tag>
                  </div>
                  <div class="req-row-meta">
                    <el-tag v-if="r.codeRepoId" size="small" effect="plain">
                      仓 · {{ codeRepoNameOf(r.codeRepoId) }}
                    </el-tag>
                    <el-tag v-if="r.assigneePersonId" size="small" effect="plain">
                      负责 · {{ personNameOf(r.assigneePersonId) }}
                    </el-tag>
                    <span class="req-time">{{ formatTime(r.updatedAt) }}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- ── M5.x 公司模型配置 tab ───────────────────────────────────── -->
        <div v-else-if="activeMainTab === 'llm-configs'">
          <div class="section-header" style="margin-top: 16px">
            <div>
              <h3 class="section-title">公司共有 LLM 配置</h3>
              <p class="section-hint">
                公司可以挂多条 LLM 配置 (例: Claude 主用 + GPT 备用 + 内部网关).
                AI Person 在 "设置 → 大脑配置" 里选「公司模型」时, 从这里的列表选一条.
                Token 入库后不再回显明文; 只有"已配置"标记.
              </p>
            </div>
            <el-button type="primary" size="small" :icon="Plus" @click="openCreateLLMConfig">
              新建模型配置
            </el-button>
          </div>

          <div v-if="loadingLLMConfigs" style="padding: 24px 0">
            <el-skeleton :rows="3" animated />
          </div>
          <div v-else-if="!llmConfigs.length" class="empty-members">
            <el-empty description="尚未配置公司模型, 点击「新建模型配置」添加" :image-size="60" />
          </div>
          <div v-else class="llm-cfg-list">
            <div v-for="cfg in llmConfigs" :key="cfg.id" class="llm-cfg-row">
              <div class="llm-cfg-info">
                <div class="llm-cfg-head">
                  <span class="llm-cfg-label">{{ cfg.label }}</span>
                  <el-tag size="small" :type="cfg.provider === 'custom' ? 'warning' : ''">
                    {{ PROVIDER_LABELS[cfg.provider] }}
                  </el-tag>
                  <code class="llm-cfg-model">{{ cfg.model }}</code>
                </div>
                <div class="llm-cfg-meta">
                  <el-tag v-if="cfg.hasToken" size="small" type="success" effect="plain">Token 已配置</el-tag>
                  <el-tag v-else size="small" type="danger" effect="plain">缺 Token</el-tag>
                  <span v-if="cfg.baseUrl" class="llm-cfg-baseurl">{{ cfg.baseUrl }}</span>
                  <span v-if="cfg.notes" class="llm-cfg-notes">· {{ cfg.notes }}</span>
                </div>
              </div>
              <div class="llm-cfg-actions">
                <el-button
                  size="small" type="primary" plain
                  :loading="applyingLlmConfigId === cfg.id"
                  :disabled="!cfg.hasToken"
                  @click="handleApplyLlmToAll(cfg)"
                >应用到全员</el-button>
                <el-button size="small" text type="primary" @click="openEditLLMConfig(cfg)">编辑</el-button>
                <el-button size="small" text type="danger" @click="handleDeleteLLMConfig(cfg)">删除</el-button>
              </div>
            </div>
          </div>
        </div>

        <!-- ── Skill 包 tab (M2.5) ──────────────────────────────────────── -->
        <div v-else-if="activeMainTab === 'skills'">
          <div class="skills-header">
            <div>
              <h3 class="skills-title">Skill 包</h3>
              <p class="skills-hint">公司内 AI Person 可按需 load 的指南包。内置（仓内）+ 公司专属（{root}/companies/{id}/skills/）。</p>
            </div>
            <el-button size="small" :loading="loadingSkills" :icon="Refresh" @click="loadSkills">刷新</el-button>
          </div>
          <div v-if="loadingSkills && !skills.length" class="skills-empty">加载中…</div>
          <div v-else-if="!skills.length" class="skills-empty">还没有任何 Skill 包。</div>
          <div v-else class="skills-grid">
            <div v-for="s in skills" :key="s.id" class="skill-card" @click="openSkillDetail(s)">
              <div class="skill-card-head">
                <span class="skill-name">{{ s.name }}</span>
                <el-tag size="small" :type="s.source === 'company' ? 'success' : 'info'">
                  {{ s.source === 'company' ? '公司' : '内置' }}
                </el-tag>
              </div>
              <div class="skill-id">{{ s.id }} · v{{ s.version }}</div>
              <div class="skill-desc">{{ s.description }}</div>
              <div v-if="s.trigger" class="skill-trigger">触发：{{ s.trigger }}</div>
              <div v-if="s.tags.length" class="skill-tags">
                <el-tag v-for="t in s.tags" :key="t" size="small" effect="plain">{{ t }}</el-tag>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>

    <!-- M4.3: 归档详情 dialog -->
    <el-dialog append-to-body
      v-model="showArchiveDetail"
      :title="archiveDetail?.project?.name ? `${archiveDetail.project.name} · 档案` : '项目档案'"
      width="780px"
      top="5vh"
    >
      <div v-if="loadingArchiveDetail">
        <el-skeleton :rows="6" animated />
      </div>
      <div v-else-if="archiveDetail" class="archive-detail">
        <p class="archive-section-title">基本信息</p>
        <div class="archive-meta-row">
          <span>状态：</span>
          <el-tag size="small" :type="archiveDetail.project.status === 'active' ? 'success' : 'info'">
            {{ archiveDetail.project.status === 'active' ? '进行中' : '已归档' }}
          </el-tag>
        </div>
        <div v-if="archiveDetail.project.description" class="archive-meta-row">
          <span>描述：</span>{{ archiveDetail.project.description }}
        </div>
        <div v-if="archiveDetail.project.archiveTagName" class="archive-meta-row">
          <span>归档 git tag：</span>
          <code class="archive-tag">{{ archiveDetail.project.archiveTagName }}</code>
          <span class="archive-tag-hint">(已打在所有关联 CodeRepo 的 defaultBranch HEAD)</span>
        </div>

        <p class="archive-section-title">聊天 ({{ archiveDetail.chats.length }})</p>
        <div v-if="!archiveDetail.chats.length" class="archive-empty">无聊天记录</div>
        <div v-else>
          <div v-for="c in archiveDetail.chats" :key="c.id" class="archive-row">
            <span class="archive-row-name">{{ c.name || `(${c.type})` }}</span>
            <span class="archive-row-meta">{{ c.messageCount }} 条消息 · {{ formatTime(c.updatedAt) }}</span>
          </div>
        </div>

        <p class="archive-section-title">PR ({{ archiveDetail.pushRequests.length }})</p>
        <div v-if="!archiveDetail.pushRequests.length" class="archive-empty">无 PR 记录</div>
        <div v-else>
          <div v-for="pr in archiveDetail.pushRequests" :key="pr.id" class="archive-row">
            <el-tag size="small" :type="prStatusType(pr.status)">{{ prStatusLabel(pr.status) }}</el-tag>
            <span class="archive-row-name">{{ pr.summary }}</span>
            <span class="archive-row-meta">{{ pr.sourceBranch }} → {{ pr.targetRef }}</span>
          </div>
        </div>

        <p class="archive-section-title">交付物清单 ({{ archiveDetail.deliveryManifests.filter(m => m.exists).length }} / {{ archiveDetail.deliveryManifests.length }})</p>
        <div v-if="!archiveDetail.deliveryManifests.length" class="archive-empty">尚无 merged PR 的交付清单</div>
        <div v-else>
          <div v-for="m in archiveDetail.deliveryManifests" :key="m.pushRequestId" class="archive-row">
            <el-tag size="small" :type="m.exists ? 'success' : 'warning'">{{ m.exists ? '已生成' : '缺失' }}</el-tag>
            <code class="archive-manifest-path">{{ m.path }}</code>
          </div>
        </div>
      </div>
    </el-dialog>

    <!-- M5.3: 新建仓 dialog -->
    <el-dialog append-to-body v-model="showCreateRepo" title="新建仓" width="540px" :close-on-click-modal="false">
      <el-form label-position="top" ref="createRepoFormRef" :model="createRepoForm">
        <el-form-item label="名称 (slug, 字母数字 . _ -)" required>
          <el-input v-model="createRepoForm.name" placeholder="例：myapp-frontend" />
        </el-form-item>
        <el-form-item label="描述">
          <el-input v-model="createRepoForm.description" type="textarea" :rows="2" placeholder="一句话说用途" />
        </el-form-item>
        <el-form-item label="类型">
          <el-radio-group v-model="createRepoForm.kind">
            <el-radio-button label="project">项目仓</el-radio-button>
            <el-radio-button label="docs">文档仓</el-radio-button>
            <el-radio-button label="standard">标准库</el-radio-button>
          </el-radio-group>
          <div class="form-help-text">
            项目仓：代码 / 资源；文档仓：纯文档项目, 或多角色项目里 PM/设计/规格文档独立的仓；
            标准库：公司级跨项目复用. 三者机制完全一致, 仅分类不同.
          </div>
        </el-form-item>
        <el-form-item label="默认分支">
          <el-input v-model="createRepoForm.defaultBranch" placeholder="main" />
        </el-form-item>
        <el-form-item label="基线来源">
          <el-radio-group v-model="createRepoForm.sourceType">
            <el-radio-button label="empty">空仓 (git init)</el-radio-button>
            <el-radio-button label="git-url">从 git URL 克隆</el-radio-button>
          </el-radio-group>
        </el-form-item>
        <el-form-item v-if="createRepoForm.sourceType === 'git-url'" label="远程 URL">
          <el-input v-model="createRepoForm.gitUrl" placeholder="https://github.com/user/repo.git" />
          <div class="form-help-text">
            公开仓直接克隆；私有仓在 URL 中带 token，例如：<br />
            <code>https://oauth2:&lt;token&gt;@github.com/org/repo.git</code>
          </div>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="showCreateRepo = false">取消</el-button>
        <el-button type="primary" :loading="creatingRepo" @click="handleCreateRepo">创建</el-button>
      </template>
    </el-dialog>

    <!-- Skill 详情 dialog (M2.5) -->
    <el-dialog append-to-body v-model="showSkillDetail" :title="selectedSkill?.name || ''" width="720px" top="6vh">
      <div v-if="selectedSkill" class="skill-detail">
        <div class="skill-detail-meta">
          <code>{{ selectedSkill.id }}</code> · v{{ selectedSkill.version }} ·
          <el-tag size="small" :type="selectedSkill.source === 'company' ? 'success' : 'info'">
            {{ selectedSkill.source === 'company' ? '公司' : '内置' }}
          </el-tag>
        </div>
        <p class="skill-detail-desc">{{ selectedSkill.description }}</p>
        <div v-if="selectedSkill.trigger" class="skill-detail-trigger">
          <strong>触发：</strong>{{ selectedSkill.trigger }}
        </div>
        <pre class="skill-detail-content">{{ selectedSkill.content || '(SKILL.md content not loaded)' }}</pre>
      </div>
    </el-dialog>

    <el-dialog append-to-body v-model="showReviewPolicyConfig" title="配置 PR 审核规则" width="560px" :close-on-click-modal="false">
      <el-form label-position="top">
        <el-form-item label="最少审核人数">
          <el-input-number v-model="reviewPolicyForm.minReviewers" :min="1" :max="20" />
        </el-form-item>
        <el-form-item label="可执行审核人员">
          <el-select v-model="reviewPolicyForm.reviewerPersonIds" multiple filterable style="width:100%">
            <el-option v-for="m in company?.members ?? []" :key="m.personId" :label="m.person.name" :value="m.personId" />
          </el-select>
        </el-form-item>
        <el-form-item label="可执行合并人员">
          <el-select v-model="reviewPolicyForm.mergerPersonIds" multiple filterable style="width:100%">
            <el-option v-for="m in company?.members ?? []" :key="m.personId" :label="m.person.name" :value="m.personId" />
          </el-select>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="showReviewPolicyConfig = false">取消</el-button>
        <el-button type="primary" :loading="savingReviewPolicy" @click="handleSaveReviewPolicy">保存</el-button>
      </template>
    </el-dialog>

    <!-- Edit Dialog -->
    <el-dialog append-to-body v-model="showEdit" title="编辑公司信息" width="460px" :close-on-click-modal="false">
      <el-form ref="editFormRef" :model="editForm" label-position="top">
        <el-form-item label="公司名称" :rules="[{ required: true, message: '请输入公司名称' }]">
          <el-input v-model="editForm.name" />
        </el-form-item>
        <el-form-item label="行业">
          <el-input v-model="editForm.industry" />
        </el-form-item>
        <el-form-item label="简介">
          <el-input v-model="editForm.description" type="textarea" :rows="3" />
        </el-form-item>
        <el-form-item label="状态">
          <el-radio-group v-model="editForm.status">
            <el-radio value="ACTIVE">运营中</el-radio>
            <el-radio value="INACTIVE">停用</el-radio>
          </el-radio-group>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="showEdit = false">取消</el-button>
        <el-button type="primary" :loading="saving" @click="handleSave">保存</el-button>
      </template>
    </el-dialog>

    <!-- Workspace Config Dialog -->
    <el-dialog append-to-body v-model="showWorkspaceConfig" title="配置工作空间根目录" width="520px" :close-on-click-modal="false">
      <el-alert type="info" :closable="false" style="margin-bottom:16px">
        <template #title>
          设置公司工作空间根目录（服务器绝对路径）。系统会自动派生：<br>
          · 共享空间：<b>根目录/share</b><br>
          · 员工空间：<b>根目录/worker/{personId}</b>
        </template>
      </el-alert>
      <el-form label-position="top">
        <el-form-item label="工作空间根目录">
          <el-input
            v-model="wsPathForm.sharedWorkspacePath"
            placeholder="例：/workspace/company/abc123  或  D:\workspace\company\abc123"
            style="font-family:monospace"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="showWorkspaceConfig = false">取消</el-button>
        <el-button type="primary" :loading="savingWsPath" @click="handleSaveWorkspacePath">保存</el-button>
      </template>
    </el-dialog>

    <AddMemberDialog
      v-model="showAddMember"
      :company-id="company.id"
      @added="onMemberAdded"
    />

    <!-- 新建项目对话框 -->
    <el-dialog append-to-body v-model="showCreateProject" title="新建项目" width="440px" :close-on-click-modal="false">
      <el-form label-position="top">
        <el-form-item label="项目名称" required>
          <el-input v-model="newProjectForm.name" placeholder="例：Q2 营销策划" />
        </el-form-item>
        <el-form-item label="项目描述">
          <el-input v-model="newProjectForm.description" type="textarea" :rows="3" placeholder="可选" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="showCreateProject = false">取消</el-button>
        <el-button type="primary" :loading="creatingProject" :disabled="!newProjectForm.name" @click="handleCreateProject">创建</el-button>
      </template>
    </el-dialog>

    <!-- 项目文件弹窗 (M0.5: git 单轨制,操作的是 owner 的 worker 副本) -->
    <el-dialog append-to-body v-model="showProjectDetail" :title="activeProject?.name" width="780px" :close-on-click-modal="false" top="5vh">
      <div v-if="activeProject">
        <!-- M5.3 Phase 2 补漏: 关联仓卡片 -->
        <div class="project-repos-card">
          <div class="project-repos-head">
            <span class="project-repos-title">关联仓 ({{ projectRepoLinks.length }})</span>
            <el-button size="small" type="primary" plain :disabled="!attachableRepos.length"
              @click="showAttachRepo = true">关联已有仓</el-button>
          </div>
          <div v-if="loadingProjectRepos" class="project-repos-loading">
            <el-skeleton :rows="2" animated />
          </div>
          <div v-else-if="!projectRepoLinks.length" class="project-repos-empty">
            尚无关联仓。新建项目时会自动配套归档仓；老项目可在「代码 / 资源仓」tab 用「迁移老项目」一键补全。
          </div>
          <div v-else class="project-repo-rows">
            <div v-for="link in projectRepoLinks" :key="link.codeRepoId" class="project-repo-row">
              <div class="prr-info">
                <span class="prr-name">{{ link.repo.name }}</span>
                <el-tag size="small" :type="repoKindType(link.repo.kind)">{{ repoKindLabel(link.repo.kind) }}</el-tag>
                <el-tag v-if="link.role" size="small" effect="plain">{{ link.role }}</el-tag>
                <code class="prr-path">{{ link.repo.bareRepoPath }}</code>
              </div>
              <div class="prr-actions">
                <el-tag v-if="link.repo.kind === 'archive'" size="small" effect="plain" type="info">系统专属</el-tag>
                <el-button v-else size="small" text type="danger" @click="handleDetachRepo(link)">解除</el-button>
              </div>
            </div>
          </div>
        </div>

        <!-- M5.3 Phase 3: 项目内需求列表 -->
        <div class="project-reqs-card">
          <div class="project-reqs-head">
            <span class="project-reqs-title">需求 ({{ projectRequirements.length }})</span>
            <el-button size="small" type="primary" plain :icon="Plus"
              @click="openCreateRequirement(activeProject!.id)">新建需求</el-button>
          </div>
          <div v-if="loadingProjectRequirements" class="project-reqs-loading">
            <el-skeleton :rows="2" animated />
          </div>
          <div v-else-if="!projectRequirements.length" class="project-reqs-empty">
            暂无需求。点击「新建需求」添加，或在公司"需求" tab 把 standalone 需求移入本项目。
          </div>
          <div v-else class="project-req-rows">
            <div v-for="r in projectRequirements" :key="r.id" class="project-req-row" @click="openEditRequirement(r)">
              <div class="prr-main">
                <el-tag size="small" :type="REQUIREMENT_STATUS_META[r.status].type">
                  {{ REQUIREMENT_STATUS_META[r.status].label }}
                </el-tag>
                <span class="prr-title">{{ r.title }}</span>
              </div>
              <div class="prr-meta">
                <span v-if="r.codeRepoId" class="prr-meta-item">仓 · {{ codeRepoNameOf(r.codeRepoId) }}</span>
                <span v-if="r.assigneePersonId" class="prr-meta-item">负责 · {{ personNameOf(r.assigneePersonId) }}</span>
              </div>
            </div>
          </div>
        </div>

        <div style="display:flex; gap:8px; margin: 16px 0; align-items:center">
          <span style="font-size:13px; color:var(--color-text-secondary)">
            项目文件 (我的工作副本 · {{ docViewerPersonName }})
          </span>
          <el-button size="small" type="primary" :icon="Plus" @click="showAddDoc = true" :disabled="!docViewerPersonId">添加文件</el-button>
        </div>
        <div v-if="!docViewerPersonId" style="padding:16px 0; color:var(--color-text-secondary); font-size:13px">
          请先在身份切换中选择一个公司成员才能查看/编辑项目文件。
        </div>
        <div v-else-if="!projectDocs.length" style="text-align:center;padding:24px 0">
          <el-empty description="暂无文件" :image-size="48" />
        </div>
        <div v-else class="doc-list">
          <div v-for="doc in projectDocs" :key="doc.path" class="doc-row">
            <div class="doc-title">{{ doc.path }}</div>
            <el-tag size="small" type="info">{{ doc.type }}</el-tag>
            <div class="doc-actions">
              <el-button size="small" text type="primary" @click="editSharedDoc(doc)" v-if="doc.type === 'file'">编辑</el-button>
              <el-button size="small" text type="danger" @click="handleDeleteDoc(doc)" v-if="doc.type === 'file'">删除</el-button>
            </div>
          </div>
        </div>
      </div>
    </el-dialog>

    <!-- 关联已有仓 dialog -->
    <el-dialog v-model="showAttachRepo" title="关联已有代码仓" width="480px" append-to-body>
      <el-form label-position="top">
        <el-form-item label="选择仓">
          <el-select v-model="attachRepoForm.codeRepoId" filterable style="width:100%" placeholder="选一个公司池里的代码仓">
            <el-option
              v-for="r in attachableRepos"
              :key="r.id"
              :label="`${r.name}  (${repoKindLabel(r.kind)})`"
              :value="r.id"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="角色 (可选)">
          <el-input v-model="attachRepoForm.role" placeholder="例如: frontend / backend / ui-design (自由文本)" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="showAttachRepo = false">取消</el-button>
        <el-button type="primary" :loading="attaching" :disabled="!attachRepoForm.codeRepoId" @click="handleAttachRepo">
          关联
        </el-button>
      </template>
    </el-dialog>

    <!-- M5.3 Phase 3: 新建 / 编辑需求 dialog -->
    <el-dialog
      v-model="showRequirementDialog"
      :title="editingRequirement ? '编辑需求' : '新建需求'"
      width="640px"
      :close-on-click-modal="false"
      append-to-body
    >
      <el-form label-position="top">
        <el-form-item label="标题" required>
          <el-input v-model="requirementForm.title" placeholder="一句话描述这个需求做什么" />
        </el-form-item>
        <el-form-item label="详细描述">
          <el-input
            v-model="requirementForm.description"
            type="textarea"
            :rows="5"
            placeholder="背景 / 验收标准 / 实现思路 — 支持 markdown"
          />
        </el-form-item>
        <el-form-item label="状态">
          <el-radio-group v-model="requirementForm.status">
            <el-radio-button v-for="s in REQUIREMENT_STATUSES" :key="s" :label="s">
              {{ REQUIREMENT_STATUS_META[s].label }}
            </el-radio-button>
          </el-radio-group>
        </el-form-item>
        <el-form-item label="归属项目">
          <el-select v-model="requirementForm.projectId" placeholder="不选 = standalone (跨项目)" clearable
            filterable style="width:100%">
            <el-option v-for="p in projects" :key="p.id" :value="p.id" :label="p.name" />
          </el-select>
          <div class="form-help-text">选项目后，关联仓限定为该项目的关联仓。</div>
        </el-form-item>
        <el-form-item label="关联代码仓 (可选)">
          <el-select v-model="requirementForm.codeRepoId" placeholder="选一个仓" clearable filterable style="width:100%">
            <el-option
              v-for="r in requirementFormAvailableRepos"
              :key="r.id"
              :value="r.id"
              :label="`${r.name}  (${repoKindLabel(r.kind)})`"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="负责人 (可选)">
          <el-select v-model="requirementForm.assigneePersonId" placeholder="指派给公司成员" clearable filterable
            style="width:100%">
            <el-option v-for="m in company?.members ?? []" :key="m.personId" :value="m.personId"
              :label="m.person.name" />
          </el-select>
        </el-form-item>
      </el-form>
      <template #footer>
        <div style="display:flex; justify-content:space-between; width:100%; align-items:center">
          <div>
            <el-button v-if="editingRequirement" type="danger" text @click="handleDeleteRequirement">删除</el-button>
          </div>
          <div style="display:flex; gap:8px; align-items:center">
            <el-button
              v-if="editingRequirement && requirementForm.assigneePersonId"
              :loading="dispatchingRequirement"
              type="success"
              plain
              @click="handleDispatchRequirement"
              title="生成一条 todo 给负责人, 携带需求 + 代码仓上下文"
            >派工到负责人</el-button>
            <el-button @click="showRequirementDialog = false">取消</el-button>
            <el-button type="primary" :loading="savingRequirement" :disabled="!requirementForm.title.trim()"
              @click="handleSaveRequirement">{{ editingRequirement ? '保存' : '创建' }}</el-button>
          </div>
        </div>
      </template>
    </el-dialog>

    <!-- M5.x 新建 / 编辑 LLM 配置 dialog -->
    <el-dialog
      v-model="showLLMConfigDialog"
      :title="editingLLMConfig ? '编辑模型配置' : '新建模型配置'"
      width="640px"
      :close-on-click-modal="false"
      append-to-body
    >
      <el-form label-position="top">
        <el-form-item label="显示名" required>
          <el-input v-model="llmConfigForm.label" placeholder="例: Claude Sonnet 4 (主用)" />
        </el-form-item>
        <el-form-item label="Provider" required>
          <el-radio-group v-model="llmConfigForm.provider">
            <el-radio-button label="anthropic">Claude</el-radio-button>
            <el-radio-button label="openai">OpenAI</el-radio-button>
            <el-radio-button label="custom">自定义 (OpenAI 兼容)</el-radio-button>
          </el-radio-group>
        </el-form-item>
        <el-form-item label="模型名" required>
          <el-input v-model="llmConfigForm.model"
            :placeholder="llmConfigForm.provider === 'anthropic' ? 'claude-sonnet-4-6' : llmConfigForm.provider === 'openai' ? 'gpt-4o' : 'qwen2.5-72b 等自定义别名'" />
        </el-form-item>
        <el-form-item :label="editingLLMConfig ? 'API Token (留空保持原值)' : 'API Token'">
          <el-input v-model="llmConfigForm.token" type="password" show-password
            :placeholder="editingLLMConfig && editingLLMConfig.hasToken ? '••••••••••• (已配置, 留空不修改)' : '入库后不再回显明文'" />
        </el-form-item>
        <template v-if="llmConfigForm.provider === 'custom'">
          <el-form-item label="Base URL">
            <el-input v-model="llmConfigForm.baseUrl" placeholder="http://localhost:11434/v1" />
          </el-form-item>
          <el-form-item :label="editingLLMConfig && editingLLMConfig.hasAuthToken ? 'X-Auth-Token (已配置, 留空不修改)' : 'X-Auth-Token (可选, 用于网关额外鉴权)'">
            <el-input v-model="llmConfigForm.authToken" type="password" show-password placeholder="网关自定义 token 头" />
          </el-form-item>
          <el-form-item>
            <el-checkbox v-model="llmConfigForm.skipSsl">跳过 SSL 证书验证 (自签证书 / 内网用)</el-checkbox>
          </el-form-item>
          <el-form-item>
            <el-checkbox v-model="llmConfigForm.bypassProxy">绕过系统代理</el-checkbox>
          </el-form-item>
          <el-form-item v-if="!llmConfigForm.bypassProxy" label="不走代理的地址 (逗号分隔)">
            <el-input v-model="llmConfigForm.noProxy" placeholder="localhost,127.0.0.1,*.internal" />
          </el-form-item>
        </template>
        <el-row :gutter="12">
          <el-col :span="12">
            <el-form-item label="请求超时 (ms, 可选)">
              <el-input-number v-model="llmConfigForm.timeoutMs" :min="1000" :step="10000" style="width:100%" />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item label="单次回复最大 Token (可选)">
              <el-input-number v-model="llmConfigForm.maxTokens" :min="256" :step="1024" style="width:100%" />
            </el-form-item>
          </el-col>
        </el-row>
        <el-form-item label="备注 / 用途">
          <el-input v-model="llmConfigForm.notes" type="textarea" :rows="2"
            placeholder="例: 默认主用, 仅限 production 任务使用" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="showLLMConfigDialog = false">取消</el-button>
        <el-button type="primary" :loading="savingLLMConfig"
          :disabled="!llmConfigForm.label.trim() || !llmConfigForm.model.trim()"
          @click="handleSaveLLMConfig">
          {{ editingLLMConfig ? '保存' : '创建' }}
        </el-button>
      </template>
    </el-dialog>

    <!-- 新增/编辑文件弹窗 -->
    <el-dialog append-to-body v-model="showDocEditor" :title="editingDoc ? '编辑文件' : '新建文件'" width="680px" :close-on-click-modal="false">
      <el-form label-position="top">
        <el-form-item label="文件路径 (相对项目根)">
          <el-input v-model="docForm.title" :disabled="!!editingDoc" placeholder="例如 README.md" />
        </el-form-item>
        <el-form-item label="内容">
          <el-input v-model="docForm.content" type="textarea" :rows="12" style="font-family:monospace" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="showDocEditor = false">取消</el-button>
        <el-button type="primary" :loading="savingDoc" @click="handleSaveDoc">保存</el-button>
      </template>
    </el-dialog>

    <!-- 新增文件弹窗 -->
    <el-dialog append-to-body v-model="showAddDoc" title="添加文件" width="440px" :close-on-click-modal="false">
      <el-form label-position="top">
        <el-form-item label="文件路径 (相对项目根)" required>
          <el-input v-model="newDocForm.title" placeholder="例如 README.md / docs/spec.md" />
        </el-form-item>
        <el-form-item label="初始内容">
          <el-input v-model="newDocForm.content" type="textarea" :rows="6" style="font-family:monospace" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="showAddDoc = false">取消</el-button>
        <el-button type="primary" :loading="addingDoc" :disabled="!newDocForm.title" @click="handleAddDoc">创建</el-button>
      </template>
    </el-dialog>
  </div>

  <div v-else-if="loading" class="loading-center">
    <el-skeleton :rows="8" animated />
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  ArrowLeft, Delete, Edit, Plus, User, OfficeBuilding, Position, Close, ChatDotRound, Refresh,
} from '@element-plus/icons-vue'
import { ElMessageBox, ElMessage } from 'element-plus'
import AddMemberDialog from '@/components/company/AddMemberDialog.vue'
import CompanyDashboardTab from '@/components/dashboard/CompanyDashboardTab.vue'
import { useCompaniesStore } from '@/stores/companies'
import { useIdentityStore } from '@/stores/identity'
import {
  getOrCreateGroupChat,
  getCompanyDashboard,
  listProjects,
  createProject,
  deleteProject,
  listProjectFiles,
  readProjectFile,
  writeProjectFile,
  deleteProjectFile,
  initWorkspace,
  getWorkspaceReviewPolicy,
  listCompanySkills,
  readCompanySkill,
  updateWorkspaceReviewPolicy,
} from '@/api/companies'
import type { CompanyDashboardDTO, CompanySkillSummary, CompanySkillDetail } from '@/api/companies'
import { updateTodoStatus } from '@/api/persons'
import { getProjectArchiveDetail, searchArchive } from '@/api/companies'
import type { ArchiveDetailDTO, ArchiveSearchHit } from '@/api/companies'
import { listCodeRepos, createCodeRepo, deleteCodeRepo, listProjectRepos, addProjectRepo, removeProjectRepo } from '@/api/companies'
import type { CodeRepoDTO, ProjectRepoLinkDTO } from '@/api/companies'
import {
  createRequirement, listRequirements, updateRequirement, deleteRequirement, dispatchRequirement,
  REQUIREMENT_STATUSES, REQUIREMENT_STATUS_META,
} from '@/api/requirements'
import type { RequirementDTO, RequirementStatus } from '@/api/requirements'
import {
  listCompanyLLMConfigs, createCompanyLLMConfig, updateCompanyLLMConfig, deleteCompanyLLMConfig,
  listCompanyLLMConfigReferences,
  PROVIDER_LABELS,
} from '@/api/llm-configs'
import type {
  CompanyLLMConfigDTO, CreateCompanyLLMConfigInput, LLMProviderId,
} from '@/api/llm-configs'
import type { CompanyMemberDTO, ProjectDTO, ProjectFileEntryDTO } from '@claw/shared'

const route         = useRoute()
const router        = useRouter()
const store         = useCompaniesStore()
const identityStore = useIdentityStore()

const loading          = ref(false)
const showEdit         = ref(false)
const showAddMember    = ref(false)
const saving           = ref(false)
const openingGroupChat = ref(false)
const editFormRef      = ref()

// ── Workspace config state ───────────────────────────────────────────────────
const showWorkspaceConfig = ref(false)
const savingWsPath        = ref(false)
const initingWorkspace    = ref(false)
const wsPathForm          = ref({ sharedWorkspacePath: '' })
const showReviewPolicyConfig = ref(false)
const savingReviewPolicy = ref(false)
const reviewPolicyForm = ref({ minReviewers: 1, reviewerPersonIds: [] as string[], mergerPersonIds: [] as string[] })

function openWorkspaceConfig() {
  wsPathForm.value.sharedWorkspacePath = company.value?.sharedWorkspacePath ?? ''
  showWorkspaceConfig.value = true
}

async function handleSaveWorkspacePath() {
  savingWsPath.value = true
  try {
    await store.update(company.value!.id, {
      sharedWorkspacePath: wsPathForm.value.sharedWorkspacePath || undefined,
    })
    showWorkspaceConfig.value = false
    ElMessage.success('工作空间根目录已更新')
  } catch (err: any) {
    ElMessage.error(err?.response?.data?.message ?? '保存失败')
  } finally {
    savingWsPath.value = false
  }
}

async function handleInitWorkspace() {
  if (!company.value?.sharedWorkspacePath) {
    ElMessage.warning('请先配置工作空间根目录')
    return
  }
  initingWorkspace.value = true
  try {
    const result = await initWorkspace(company.value.id)
    const dirs = (result as any).created ?? []
    ElMessage.success(dirs.length > 0 ? `目录已创建：${dirs.join(', ')}` : '目录已存在，无需初始化')
  } catch (err: any) {
    ElMessage.error(err?.response?.data?.message ?? '初始化失败')
  } finally {
    initingWorkspace.value = false
  }
}

async function openReviewPolicyConfig() {
  if (!company.value) return
  const data = await getWorkspaceReviewPolicy(company.value.id)
  reviewPolicyForm.value = {
    minReviewers: data.minReviewers ?? 1,
    reviewerPersonIds: data.reviewerPersonIds ?? [],
    mergerPersonIds: data.mergerPersonIds ?? [],
  }
  showReviewPolicyConfig.value = true
}

async function handleSaveReviewPolicy() {
  if (!company.value) return
  savingReviewPolicy.value = true
  try {
    await updateWorkspaceReviewPolicy(company.value.id, reviewPolicyForm.value)
    ElMessage.success('PR 审核规则已保存')
    showReviewPolicyConfig.value = false
  } catch (err: any) {
    ElMessage.error(err?.response?.data?.message ?? '保存失败')
  } finally {
    savingReviewPolicy.value = false
  }
}

// ── Workspace / Project state ────────────────────────────────────────────────
type MainTabKey = 'dashboard' | 'members' | 'workspace' | 'repos' | 'requirements' | 'llm-configs' | 'skills'
const activeMainTab   = ref<MainTabKey>('dashboard')
// IA: 按使用频率排序 — 日常经营(看板/需求/项目) → 资产(仓库/成员) → 配置(技能包/模型)
const mainTabs: { key: MainTabKey; label: string }[] = [
  { key: 'dashboard', label: '看板' },
  { key: 'requirements', label: '需求' },
  { key: 'workspace', label: '项目' },
  { key: 'repos', label: '仓库' },
  { key: 'members', label: '成员' },
  { key: 'skills', label: '技能包' },
  { key: 'llm-configs', label: '模型配置' },
]
const projects             = ref<ProjectDTO[]>([])
const loadingProjects      = ref(false)
// M4.3 / M4.4: 项目状态过滤 + 档案搜索 + 详情 dialog
const projectStatusFilter  = ref<'active' | 'archived'>('active')
const archiveSearchKeyword = ref('')
const archiveSearching     = ref(false)
const archiveSearchHits    = ref<ArchiveSearchHit[]>([])
const showArchiveDetail    = ref(false)
const loadingArchiveDetail = ref(false)
const archiveDetail        = ref<ArchiveDetailDTO | null>(null)

// ── M5.3 Phase 2: 代码 / 资源仓 ────────────────────────────────────────
const codeRepos        = ref<CodeRepoDTO[]>([])
const loadingCodeRepos = ref(false)
const showCreateRepo   = ref(false)
const creatingRepo     = ref(false)
const createRepoForm   = ref({
  name: '',
  description: '',
  kind: 'project' as 'standard' | 'project' | 'docs',
  defaultBranch: 'main',
  sourceType: 'empty' as 'empty' | 'git-url',
  gitUrl: '',
})

// M5.3 Phase 2: 项目详情里的关联仓
const projectRepoLinks   = ref<ProjectRepoLinkDTO[]>([])
const loadingProjectRepos = ref(false)
const showAttachRepo     = ref(false)
const attaching          = ref(false)
const attachRepoForm     = ref<{ codeRepoId: string; role: string }>({ codeRepoId: '', role: '' })

// 已关联过的仓在下拉里排除
const attachableRepos = computed(() => {
  const linked = new Set(projectRepoLinks.value.map(l => l.codeRepoId))
  return codeRepos.value.filter(r => !linked.has(r.id) && r.kind !== 'archive')
})

// ── M5.x 公司共有 LLM 配置 ─────────────────────────────────────────────
const llmConfigs = ref<CompanyLLMConfigDTO[]>([])

// 一键覆盖: 把某个公司模型配置应用到全部 AI 员工 (员工默认用公司模型, 想独立到员工设置页改)
const applyingLlmConfigId = ref<string | null>(null)
async function handleApplyLlmToAll(cfg: CompanyLLMConfigDTO) {
  if (!company.value) return
  await ElMessageBox.confirm(
    `将「${cfg.label}」(${cfg.model}) 设为公司全部 AI 员工的模型来源？员工的个人密钥等设置不受影响, 单个员工仍可在其设置页切回独立配置。`,
    '应用到全员', { type: 'warning', confirmButtonText: '应用', cancelButtonText: '取消' },
  )
  applyingLlmConfigId.value = cfg.id
  try {
    const { applyCompanyLlmToAll } = await import('@/api/persons')
    const res = await applyCompanyLlmToAll(company.value.id, cfg.id)
    ElMessage.success(`已应用到 ${res.applied} 名 AI 员工`)
  } catch (e: any) {
    ElMessage.error(e?.response?.data?.message ?? e.message)
  } finally {
    applyingLlmConfigId.value = null
  }
}
const loadingLLMConfigs = ref(false)
const showLLMConfigDialog = ref(false)
const savingLLMConfig = ref(false)
const editingLLMConfig = ref<CompanyLLMConfigDTO | null>(null)
const llmConfigForm = ref<CreateCompanyLLMConfigInput & { skipSsl: boolean; bypassProxy: boolean }>({
  label: '', provider: 'anthropic' as LLMProviderId, model: '',
  token: '', baseUrl: '', authToken: '',
  skipSsl: false, bypassProxy: false, noProxy: '',
  timeoutMs: undefined, maxTokens: undefined,
  notes: '',
})

// ── M5.3 Phase 3: 需求 ─────────────────────────────────────────────────
const requirements = ref<RequirementDTO[]>([])
const loadingRequirements = ref(false)
const reqFilter = ref<{ status?: RequirementStatus; projectId?: string; assigneePersonId?: string }>({})

// 项目详情里的需求 (按 projectId 过滤)
const projectRequirements = ref<RequirementDTO[]>([])
const loadingProjectRequirements = ref(false)

const showRequirementDialog = ref(false)
const savingRequirement = ref(false)
const dispatchingRequirement = ref(false)
const editingRequirement = ref<RequirementDTO | null>(null)
const requirementForm = ref<{
  title: string
  description: string
  status: RequirementStatus
  projectId: string | null
  codeRepoId: string | null
  assigneePersonId: string | null
}>({
  title: '', description: '', status: 'planning',
  projectId: null, codeRepoId: null, assigneePersonId: null,
})

// 公司级 tab 的分组排序
const requirementGroups = computed(() => {
  const buckets: Record<RequirementStatus, RequirementDTO[]> = {
    planning: [], developing: [], reviewing: [], testing: [], done: [], cancelled: [],
  }
  for (const r of requirements.value) buckets[r.status].push(r)
  return (REQUIREMENT_STATUSES as readonly RequirementStatus[])
    .map(s => ({ status: s, items: buckets[s] }))
    .filter(g => g.items.length > 0)
})

// 新建/编辑 dialog 里, codeRepo 下拉的可选: 选了 projectId 就限定为该项目的关联仓; 否则公司全池
const requirementFormProjectRepos = ref<ProjectRepoLinkDTO[]>([])
const requirementFormAvailableRepos = computed<CodeRepoDTO[]>(() => {
  if (requirementForm.value.projectId) {
    return requirementFormProjectRepos.value.map(l => l.repo)
  }
  return codeRepos.value
})

const showCreateProject  = ref(false)
const creatingProject    = ref(false)
const newProjectForm  = ref({ name: '', description: '' })
const activeProject   = ref<ProjectDTO | null>(null)
const projectDocs     = ref<ProjectFileEntryDTO[]>([])
const showProjectDetail = ref(false)
const showDocEditor   = ref(false)
const editingDoc      = ref<ProjectFileEntryDTO | null>(null)
const savingDoc       = ref(false)
const docForm         = ref({ title: '', content: '' })
const showAddDoc      = ref(false)
const addingDoc       = ref(false)
const newDocForm      = ref({ title: '', content: '' })

// M0.5: 文件操作走 owner 视角(后续可扩展为身份选择器)
const docViewerPersonId = computed(() => {
  const owner = company.value?.members?.find(m => m.role === 'owner')
  return owner?.personId ?? company.value?.members?.[0]?.personId ?? null
})
const docViewerPersonName = computed(() => {
  const id = docViewerPersonId.value
  if (!id) return ''
  return company.value?.members?.find(m => m.personId === id)?.person?.name ?? id
})

const company = computed(() => store.current)

const memberTypeBreakdown = computed(() => {
  const members = company.value?.members ?? []
  const total = members.length || 1
  const ai    = members.filter(m => m.person.cognitiveType === 'AI').length
  const human = members.filter(m => m.person.cognitiveType === 'HUMAN').length
  return [
    { label: 'AI',    count: ai,    pct: Math.round(ai    / total * 100), color: '#5E6AD2' },
    { label: 'Human', count: human, pct: Math.round(human / total * 100), color: '#0EA5E9' },
  ].filter(t => t.count > 0)
})

const memberRoleBreakdown = computed(() => {
  const members = company.value?.members ?? []
  return [
    { role: 'owner', label: '所有者', count: members.filter(m => m.role === 'owner').length },
    { role: 'admin', label: '管理员', count: members.filter(m => m.role === 'admin').length },
    { role: 'member', label: '成员',   count: members.filter(m => m.role === 'member').length },
  ].filter(r => r.count > 0)
})

const editForm = ref({ name: '', industry: '', description: '', status: 'ACTIVE' })

watch(company, (c) => {
  if (c) {
    editForm.value = {
      name: c.name,
      industry: c.industry ?? '',
      description: c.description ?? '',
      status: c.status,
    }
  }
}, { immediate: true })

function formatDate(d: Date | string) {
  return new Date(d).toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' })
}

function typeColor(type: string) {
  return { AI: '#5E6AD2', HUMAN: '#0EA5E9', ROBOT: '#8B5CF6' }[type] ?? '#6B7280'
}

function roleLabel(role: string) {
  return { owner: '所有者', admin: '管理员', member: '成员' }[role] ?? role
}

function roleTagType(role: string): 'danger' | 'warning' | 'info' {
  return { owner: 'danger', admin: 'warning', member: 'info' }[role] as any ?? 'info'
}

// Activity status helpers
const ACTIVITY_META: Record<string, { label: string; color: string; dotClass: string }> = {
  idle:       { label: '空闲',   color: 'var(--color-success)',      dotClass: 'status-idle' },
  busy:       { label: '忙碌',   color: 'var(--color-warning)',      dotClass: 'status-busy' },
  reflecting: { label: '反思中', color: '#8B5CF6',                   dotClass: 'status-reflecting' },
  wandering:  { label: '游荡',   color: 'var(--color-text-tertiary)', dotClass: 'status-wandering' },
  offline:    { label: '离线',   color: 'var(--color-text-tertiary)', dotClass: 'status-offline' },
}

function activityLabel(status: string) {
  return ACTIVITY_META[status]?.label ?? status
}

function activityColor(status: string, isOnline: boolean) {
  if (!isOnline && status !== 'offline') return 'var(--color-text-tertiary)'
  return ACTIVITY_META[status]?.color ?? 'var(--color-text-tertiary)'
}

function activityClass(status: string, isOnline: boolean) {
  if (!isOnline) return 'status-offline'
  return ACTIVITY_META[status]?.dotClass ?? 'status-offline'
}

async function handleOpenGroupChat() {
  const creatorPersonId = identityStore.personId
  if (!creatorPersonId) {
    ElMessage.warning('请先设置你的身份（进入「身份」选择），再创建群聊')
    return
  }
  openingGroupChat.value = true
  try {
    const chat = await getOrCreateGroupChat(company.value!.id, creatorPersonId)
    router.push({ path: '/chat', query: { chatId: chat.id } })
  } catch (err: any) {
    ElMessage.error(err?.response?.data?.message ?? '创建群聊失败')
  } finally {
    openingGroupChat.value = false
  }
}

async function handleSave() {
  saving.value = true
  try {
    await store.update(company.value!.id, {
      name: editForm.value.name,
      industry: editForm.value.industry || undefined,
      description: editForm.value.description || undefined,
      status: editForm.value.status as 'ACTIVE' | 'INACTIVE',
    })
    showEdit.value = false
    ElMessage.success('公司信息已更新')
  } finally {
    saving.value = false
  }
}

async function handleDelete() {
  await ElMessageBox.confirm(`确认删除公司「${company.value!.name}」？此操作将移除所有成员关系，不可撤销。`, '删除公司', {
    confirmButtonText: '删除',
    cancelButtonText: '取消',
    type: 'warning',
    confirmButtonClass: 'el-button--danger',
  })
  await store.remove(company.value!.id)
  ElMessage.success('公司已删除')
  router.push('/companies')
}

async function handleRemoveMember(memberId: string, name: string) {
  await ElMessageBox.confirm(`确认将「${name}」从公司中移除？`, '移除成员', {
    confirmButtonText: '移除',
    cancelButtonText: '取消',
    type: 'warning',
  })
  await store.removeMember(company.value!.id, memberId)
  ElMessage.success(`已移除成员「${name}」`)
}

function onMemberAdded(_member: CompanyMemberDTO) {
  showAddMember.value = false
  ElMessage.success('成员已添加')
}

// ── Workspace / Project handlers ─────────────────────────────────────────────

async function loadProjects() {
  if (!company.value) return
  loadingProjects.value = true
  try {
    // M4.3: 支持按 status filter (active / archived)
    projects.value = await listProjects(company.value.id, projectStatusFilter.value)
  } finally {
    loadingProjects.value = false
  }
}

async function handleCreateProject() {
  const identityPersonId = identityStore.personId
  if (!identityPersonId) {
    ElMessage.warning('请先在「身份」中设置你的 Person，才能创建项目')
    return
  }
  creatingProject.value = true
  try {
    const p = await createProject(company.value!.id, {
      name: newProjectForm.value.name,
      description: newProjectForm.value.description || undefined,
      createdByPersonId: identityPersonId,
    })
    projects.value.unshift(p)
    showCreateProject.value = false
    newProjectForm.value = { name: '', description: '' }
    ElMessage.success('项目已创建')
  } catch (err: any) {
    ElMessage.error(err?.response?.data?.message ?? '创建失败')
  } finally {
    creatingProject.value = false
  }
}

async function openProject(proj: ProjectDTO) {
  activeProject.value = proj
  showProjectDetail.value = true
  // 并行: 文件列表 + 关联仓 + 项目内需求
  await Promise.all([reloadProjectFiles(), loadProjectRepoLinks(), loadProjectRequirements()])
  // 顺带把公司池里的全部仓预热, 关联 dialog 才有可选项
  if (!codeRepos.value.length) loadCodeRepos()
}

async function loadProjectRepoLinks() {
  if (!activeProject.value || !company.value) {
    projectRepoLinks.value = []
    return
  }
  loadingProjectRepos.value = true
  try {
    projectRepoLinks.value = await listProjectRepos(company.value.id, activeProject.value.id)
  } catch (err: any) {
    projectRepoLinks.value = []
    ElMessage.error(err?.response?.data?.message ?? '加载关联仓失败')
  } finally {
    loadingProjectRepos.value = false
  }
}

async function handleAttachRepo() {
  if (!activeProject.value || !company.value || !attachRepoForm.value.codeRepoId) return
  attaching.value = true
  try {
    await addProjectRepo(company.value.id, activeProject.value.id, {
      codeRepoId: attachRepoForm.value.codeRepoId,
      role: attachRepoForm.value.role.trim() || undefined,
    })
    showAttachRepo.value = false
    attachRepoForm.value = { codeRepoId: '', role: '' }
    await loadProjectRepoLinks()
    ElMessage.success('已关联')
  } catch (err: any) {
    ElMessage.error(err?.response?.data?.message ?? '关联失败')
  } finally {
    attaching.value = false
  }
}

async function handleDetachRepo(link: ProjectRepoLinkDTO) {
  if (!activeProject.value || !company.value) return
  if (link.repo.kind === 'archive') {
    ElMessage.warning('归档仓是项目专属, 无法手动解除')
    return
  }
  try {
    await ElMessageBox.confirm(
      `确认解除项目 "${activeProject.value.name}" 与仓 "${link.repo.name}" 的关联？仓本身不会被删除。`,
      '解除关联',
      { type: 'warning', confirmButtonText: '解除', cancelButtonText: '取消' },
    )
  } catch { return }
  try {
    await removeProjectRepo(company.value.id, activeProject.value.id, link.codeRepoId)
    await loadProjectRepoLinks()
    ElMessage.success('已解除关联')
  } catch (err: any) {
    ElMessage.error(err?.response?.data?.message ?? '解除关联失败')
  }
}

// ── M5.x 公司 LLM 配置 handlers ────────────────────────────────────────

async function loadLLMConfigs() {
  if (!company.value) return
  loadingLLMConfigs.value = true
  try {
    llmConfigs.value = await listCompanyLLMConfigs(company.value.id)
  } catch (err: any) {
    llmConfigs.value = []
    ElMessage.error(err?.response?.data?.message ?? '加载模型配置失败')
  } finally {
    loadingLLMConfigs.value = false
  }
}

function resetLLMConfigForm() {
  llmConfigForm.value = {
    label: '', provider: 'anthropic', model: '',
    token: '', baseUrl: '', authToken: '',
    skipSsl: false, bypassProxy: false, noProxy: '',
    timeoutMs: undefined, maxTokens: undefined,
    notes: '',
  }
}

function openCreateLLMConfig() {
  editingLLMConfig.value = null
  resetLLMConfigForm()
  showLLMConfigDialog.value = true
}

function openEditLLMConfig(cfg: CompanyLLMConfigDTO) {
  editingLLMConfig.value = cfg
  llmConfigForm.value = {
    label: cfg.label,
    provider: cfg.provider,
    model: cfg.model,
    token: '',          // 不回显, 留空表示保持原值
    baseUrl: cfg.baseUrl ?? '',
    authToken: '',      // 不回显, 留空保持
    skipSsl: cfg.skipSsl,
    bypassProxy: cfg.bypassProxy,
    noProxy: cfg.noProxy ?? '',
    timeoutMs: cfg.timeoutMs ?? undefined,
    maxTokens: cfg.maxTokens ?? undefined,
    notes: cfg.notes ?? '',
  }
  showLLMConfigDialog.value = true
}

async function handleSaveLLMConfig() {
  if (!company.value || !llmConfigForm.value.label.trim() || !llmConfigForm.value.model.trim()) return
  savingLLMConfig.value = true
  try {
    // 编辑时 token / authToken 为空表示不修改
    const payload: Record<string, unknown> = {
      label: llmConfigForm.value.label.trim(),
      provider: llmConfigForm.value.provider,
      model: llmConfigForm.value.model.trim(),
      ...(llmConfigForm.value.token ? { token: llmConfigForm.value.token } : {}),
      ...(llmConfigForm.value.provider === 'custom'
        ? {
            baseUrl: llmConfigForm.value.baseUrl || undefined,
            ...(llmConfigForm.value.authToken ? { authToken: llmConfigForm.value.authToken } : {}),
            skipSsl: llmConfigForm.value.skipSsl,
            bypassProxy: llmConfigForm.value.bypassProxy,
            noProxy: llmConfigForm.value.bypassProxy ? undefined : (llmConfigForm.value.noProxy || undefined),
          }
        : {}),
      timeoutMs: llmConfigForm.value.timeoutMs || undefined,
      maxTokens: llmConfigForm.value.maxTokens || undefined,
      notes: llmConfigForm.value.notes || undefined,
    }
    if (editingLLMConfig.value) {
      const updated = await updateCompanyLLMConfig(company.value.id, editingLLMConfig.value.id, payload)
      const idx = llmConfigs.value.findIndex(c => c.id === updated.id)
      if (idx >= 0) llmConfigs.value.splice(idx, 1, updated)
      ElMessage.success('模型配置已更新')
    } else {
      const created = await createCompanyLLMConfig(company.value.id, payload as any)
      llmConfigs.value.push(created)
      ElMessage.success('模型配置已创建')
    }
    showLLMConfigDialog.value = false
  } catch (err: any) {
    ElMessage.error(err?.response?.data?.message ?? '保存失败')
  } finally {
    savingLLMConfig.value = false
  }
}

async function handleDeleteLLMConfig(cfg: CompanyLLMConfigDTO) {
  if (!company.value) return

  // 1. 先查谁还在用
  let refs: Array<{ personId: string; personName: string }> = []
  try {
    refs = await listCompanyLLMConfigReferences(company.value.id, cfg.id)
  } catch { /* 查失败不阻塞, 后端 delete 仍会再校验 */ }

  // 2. 据是否有引用走不同提示
  const refsText = refs.length
    ? `当前有 ${refs.length} 个 AI Person 在用此配置:\n  · ${refs.map(r => r.personName).join('\n  · ')}\n\n强制删除后这些 Person 的 LLM 调用会立刻失败 (UnprocessableEntity), 你需要分别把它们改回 personal 或换其它公司模型.`
    : `没有 Person 引用此配置, 可安全删除.`
  try {
    await ElMessageBox.confirm(
      `删除模型配置 "${cfg.label}"?\n\n${refsText}`,
      refs.length ? '危险: 强制删除会破坏 AI Person' : '删除模型配置',
      {
        type: refs.length ? 'error' : 'warning',
        confirmButtonText: refs.length ? '强制删除' : '删除',
        cancelButtonText: '取消',
        dangerouslyUseHTMLString: false,
      },
    )
  } catch { return }

  try {
    // 有引用 → 走 force 路径 (后端校验保险); 无引用 → 普通 delete
    await deleteCompanyLLMConfig(company.value.id, cfg.id, { force: refs.length > 0 })
    llmConfigs.value = llmConfigs.value.filter(c => c.id !== cfg.id)
    ElMessage.success(refs.length ? '已强制删除, 请尽快修复受影响的 Person' : '模型配置已删除')
  } catch (err: any) {
    ElMessage.error(err?.response?.data?.message ?? '删除失败')
  }
}

// ── M5.3 Phase 3: 需求 handlers ─────────────────────────────────────────

async function loadRequirements() {
  if (!company.value) return
  loadingRequirements.value = true
  try {
    const filter: Record<string, string> = {}
    if (reqFilter.value.status) filter.status = reqFilter.value.status
    if (reqFilter.value.projectId) filter.projectId = reqFilter.value.projectId
    if (reqFilter.value.assigneePersonId) filter.assigneePersonId = reqFilter.value.assigneePersonId
    requirements.value = await listRequirements(company.value.id, filter as any)
  } catch (err: any) {
    requirements.value = []
    ElMessage.error(err?.response?.data?.message ?? '加载需求失败')
  } finally {
    loadingRequirements.value = false
  }
}

async function loadProjectRequirements() {
  if (!activeProject.value || !company.value) {
    projectRequirements.value = []
    return
  }
  loadingProjectRequirements.value = true
  try {
    projectRequirements.value = await listRequirements(company.value.id, {
      projectId: activeProject.value.id,
    })
  } catch (err: any) {
    projectRequirements.value = []
    ElMessage.error(err?.response?.data?.message ?? '加载项目需求失败')
  } finally {
    loadingProjectRequirements.value = false
  }
}

function openCreateRequirement(forProjectId: string | null) {
  editingRequirement.value = null
  requirementForm.value = {
    title: '',
    description: '',
    status: 'planning',
    projectId: forProjectId,
    codeRepoId: null,
    assigneePersonId: null,
  }
  refreshRequirementFormProjectRepos()
  showRequirementDialog.value = true
}

function openEditRequirement(r: RequirementDTO) {
  editingRequirement.value = r
  requirementForm.value = {
    title: r.title,
    description: r.description ?? '',
    status: r.status,
    projectId: r.projectId,
    codeRepoId: r.codeRepoId,
    assigneePersonId: r.assigneePersonId,
  }
  refreshRequirementFormProjectRepos()
  showRequirementDialog.value = true
}

watch(() => requirementForm.value.projectId, () => {
  refreshRequirementFormProjectRepos()
  // 切换项目后, 若当前选的 codeRepo 不在新项目的关联仓里, 清掉
  const allowed = requirementFormAvailableRepos.value.map(r => r.id)
  if (requirementForm.value.codeRepoId && !allowed.includes(requirementForm.value.codeRepoId)) {
    requirementForm.value.codeRepoId = null
  }
})

async function refreshRequirementFormProjectRepos() {
  if (!requirementForm.value.projectId || !company.value) {
    requirementFormProjectRepos.value = []
    return
  }
  try {
    requirementFormProjectRepos.value = await listProjectRepos(company.value.id, requirementForm.value.projectId)
  } catch {
    requirementFormProjectRepos.value = []
  }
}

async function handleSaveRequirement() {
  if (!company.value || !requirementForm.value.title.trim()) return
  const personId = identityStore.personId
  if (!personId && !editingRequirement.value) {
    ElMessage.warning('请先在身份切换里选一个公司成员, 再创建需求')
    return
  }
  savingRequirement.value = true
  try {
    if (editingRequirement.value) {
      const r = await updateRequirement(company.value.id, editingRequirement.value.id, {
        title: requirementForm.value.title.trim(),
        description: requirementForm.value.description || undefined,
        status: requirementForm.value.status,
        projectId: requirementForm.value.projectId,
        codeRepoId: requirementForm.value.codeRepoId,
        assigneePersonId: requirementForm.value.assigneePersonId,
      })
      ElMessage.success('需求已保存')
      replaceInList(r)
    } else {
      const r = await createRequirement(company.value.id, {
        title: requirementForm.value.title.trim(),
        description: requirementForm.value.description || undefined,
        status: requirementForm.value.status,
        projectId: requirementForm.value.projectId ?? undefined,
        codeRepoId: requirementForm.value.codeRepoId ?? undefined,
        assigneePersonId: requirementForm.value.assigneePersonId ?? undefined,
        createdByPersonId: personId!,
      })
      ElMessage.success('需求已创建')
      requirements.value.unshift(r)
      if (activeProject.value && r.projectId === activeProject.value.id) {
        projectRequirements.value.unshift(r)
      }
    }
    showRequirementDialog.value = false
  } catch (err: any) {
    ElMessage.error(err?.response?.data?.message ?? '保存需求失败')
  } finally {
    savingRequirement.value = false
  }
}

function replaceInList(updated: RequirementDTO) {
  const swap = (list: RequirementDTO[]) => {
    const idx = list.findIndex(r => r.id === updated.id)
    if (idx >= 0) list.splice(idx, 1, updated)
  }
  swap(requirements.value)
  swap(projectRequirements.value)
  // 项目变更后需要重 filter 列表
  if (activeProject.value && projectRequirements.value.find(r => r.id === updated.id) && updated.projectId !== activeProject.value.id) {
    projectRequirements.value = projectRequirements.value.filter(r => r.id !== updated.id)
  }
}

async function handleDeleteRequirement() {
  if (!editingRequirement.value || !company.value) return
  try {
    await ElMessageBox.confirm(
      `确认删除需求 "${editingRequirement.value.title}"？删除后不可恢复。`,
      '删除需求',
      { type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消' },
    )
  } catch { return }
  try {
    await deleteRequirement(company.value.id, editingRequirement.value.id)
    const id = editingRequirement.value.id
    requirements.value = requirements.value.filter(r => r.id !== id)
    projectRequirements.value = projectRequirements.value.filter(r => r.id !== id)
    showRequirementDialog.value = false
    ElMessage.success('需求已删除')
  } catch (err: any) {
    ElMessage.error(err?.response?.data?.message ?? '删除需求失败')
  }
}

async function handleDispatchRequirement() {
  if (!editingRequirement.value || !company.value) return
  const personId = identityStore.personId
  if (!personId) {
    ElMessage.warning('请先在身份切换里选一个公司成员')
    return
  }
  if (!editingRequirement.value.assigneePersonId) {
    ElMessage.warning('请先指定负责人再派工')
    return
  }
  // 若 dialog 里改过 assignee/codeRepo/project, 先保存再派
  if (requirementFormHasUnsavedChanges()) {
    try {
      await ElMessageBox.confirm(
        '检测到 dialog 内有未保存改动 (负责人 / 关联仓 / 状态等). 派工会用「上次保存的版本」. 建议先点保存. 继续派工？',
        '未保存改动',
        { type: 'warning', confirmButtonText: '继续派工', cancelButtonText: '取消' },
      )
    } catch { return }
  }
  dispatchingRequirement.value = true
  try {
    const r = await dispatchRequirement(company.value.id, editingRequirement.value.id, personId)
    if (r.deduplicated) ElMessage.info(`该需求已有未完成 todo (id=${r.todoId.slice(0, 8)}), 未重复派工`)
    else ElMessage.success(`已派工 (todo=${r.todoId.slice(0, 8)})`)
  } catch (err: any) {
    ElMessage.error(err?.response?.data?.message ?? '派工失败')
  } finally {
    dispatchingRequirement.value = false
  }
}

function requirementFormHasUnsavedChanges(): boolean {
  const e = editingRequirement.value
  if (!e) return false
  const f = requirementForm.value
  return (
    e.title !== f.title.trim() ||
    (e.description ?? '') !== f.description ||
    e.status !== f.status ||
    (e.projectId ?? null) !== (f.projectId ?? null) ||
    (e.codeRepoId ?? null) !== (f.codeRepoId ?? null) ||
    (e.assigneePersonId ?? null) !== (f.assigneePersonId ?? null)
  )
}

// ── name lookup helpers ─────────────────────────────────────────────────
function projectNameOf(projectId: string): string {
  return projects.value.find(p => p.id === projectId)?.name ?? `(项目 ${projectId.slice(0, 6)})`
}
function codeRepoNameOf(codeRepoId: string): string {
  return codeRepos.value.find(r => r.id === codeRepoId)?.name ?? `(仓 ${codeRepoId.slice(0, 6)})`
}
function personNameOf(personId: string): string {
  return company.value?.members?.find(m => m.personId === personId)?.person?.name ?? `(人 ${personId.slice(0, 6)})`
}

async function reloadProjectFiles() {
  if (!activeProject.value || !docViewerPersonId.value) {
    projectDocs.value = []
    return
  }
  try {
    const list = await listProjectFiles(company.value!.id, activeProject.value.id, docViewerPersonId.value)
    projectDocs.value = list.entries
  } catch (err: any) {
    projectDocs.value = []
    ElMessage.error(err?.response?.data?.message ?? '加载文件列表失败')
  }
}

async function handleDeleteProject(proj: ProjectDTO) {
  await ElMessageBox.confirm(`确认删除项目「${proj.name}」？此操作不可撤销。`, '删除项目', { confirmButtonText: '删除', cancelButtonText: '取消', type: 'warning', confirmButtonClass: 'el-button--danger' })
  await deleteProject(company.value!.id, proj.id)
  projects.value = projects.value.filter((p) => p.id !== proj.id)
  ElMessage.success('项目已删除')
}

// ── M4.3 / M4.4 ─────────────────────────────────────────────────────────
async function openArchiveDetail(proj: ProjectDTO) {
  if (!company.value) return
  showArchiveDetail.value = true
  loadingArchiveDetail.value = true
  archiveDetail.value = null
  try {
    archiveDetail.value = await getProjectArchiveDetail(company.value.id, proj.id)
  } catch (err: any) {
    ElMessage.error(err?.message ?? '加载档案失败')
    showArchiveDetail.value = false
  } finally {
    loadingArchiveDetail.value = false
  }
}

async function runArchiveSearch() {
  if (!company.value || !archiveSearchKeyword.value.trim()) return
  archiveSearching.value = true
  try {
    const res = await searchArchive(company.value.id, archiveSearchKeyword.value.trim())
    archiveSearchHits.value = res.matches
    if (!res.matches.length) ElMessage.info('未找到匹配结果')
  } catch (err: any) {
    ElMessage.error(err?.message ?? '搜索失败')
  } finally {
    archiveSearching.value = false
  }
}

const PR_STATUS_LABEL: Record<string, string> = { open: '待审核', approved: '已批准', merged: '已合并', rejected: '已拒绝' }
const PR_STATUS_TYPE: Record<string, 'info' | 'success' | 'warning' | 'danger'> = {
  open: 'info', approved: 'warning', merged: 'success', rejected: 'danger',
}
function prStatusLabel(s: string) { return PR_STATUS_LABEL[s] ?? s }
function prStatusType(s: string) { return PR_STATUS_TYPE[s] ?? 'info' }

function formatTime(iso: string | Date) {
  const d = typeof iso === 'string' ? new Date(iso) : iso
  return d ? d.toLocaleString() : ''
}

async function editSharedDoc(doc: ProjectFileEntryDTO) {
  if (!activeProject.value || !docViewerPersonId.value) return
  editingDoc.value = doc
  try {
    const file = await readProjectFile(company.value!.id, activeProject.value.id, docViewerPersonId.value, doc.path)
    docForm.value = { title: doc.path, content: file.content }
    showDocEditor.value = true
  } catch (err: any) {
    ElMessage.error(err?.response?.data?.message ?? '读取文件失败')
  }
}

async function handleSaveDoc() {
  if (!activeProject.value || !editingDoc.value || !docViewerPersonId.value) return
  savingDoc.value = true
  try {
    await writeProjectFile(company.value!.id, activeProject.value.id, {
      personId: docViewerPersonId.value,
      path: editingDoc.value.path,
      content: docForm.value.content,
    })
    showDocEditor.value = false
    ElMessage.success('文件已保存(到工作副本,需通过 PR 进入共享空间)')
    await reloadProjectFiles()
  } catch (err: any) {
    ElMessage.error(err?.response?.data?.message ?? '保存失败')
  } finally {
    savingDoc.value = false
  }
}

async function handleDeleteDoc(doc: ProjectFileEntryDTO) {
  if (!docViewerPersonId.value) return
  await ElMessageBox.confirm(`确认删除文件「${doc.path}」？(只删工作副本)`, '删除文件', { confirmButtonText: '删除', cancelButtonText: '取消', type: 'warning' })
  await deleteProjectFile(company.value!.id, activeProject.value!.id, docViewerPersonId.value, doc.path)
  projectDocs.value = projectDocs.value.filter((d) => d.path !== doc.path)
  ElMessage.success('文件已删除')
}

async function handleAddDoc() {
  if (!docViewerPersonId.value) { ElMessage.warning('当前无可用 personId'); return }
  addingDoc.value = true
  try {
    await writeProjectFile(company.value!.id, activeProject.value!.id, {
      personId: docViewerPersonId.value,
      path: newDocForm.value.title,
      content: newDocForm.value.content,
    })
    showAddDoc.value = false
    newDocForm.value = { title: '', content: '' }
    ElMessage.success('文件已添加')
    await reloadProjectFiles()
  } catch (err: any) {
    ElMessage.error(err?.response?.data?.message ?? '添加失败')
  } finally {
    addingDoc.value = false
  }
}

watch(activeMainTab, (tab) => {
  if (tab === 'workspace') loadProjects()
  if (tab === 'dashboard') loadDashboard(false)
  if (tab === 'repos') loadCodeRepos()
  if (tab === 'requirements') {
    // 需求 tab 需要 projects + codeRepos 的名字映射, 顺手预热
    if (!projects.value.length) loadProjects()
    if (!codeRepos.value.length) loadCodeRepos()
    loadRequirements()
  }
  if (tab === 'llm-configs') loadLLMConfigs()
  // 'skills' handled by the M2.5 watch added at bottom
})

// ── M5.3 Phase 2 handlers ────────────────────────────────────────────
async function loadCodeRepos() {
  if (!company.value) return
  loadingCodeRepos.value = true
  try {
    codeRepos.value = await listCodeRepos(company.value.id)
  } catch (err: any) {
    ElMessage.error(err?.response?.data?.message ?? err?.message ?? '加载仓列表失败')
  } finally {
    loadingCodeRepos.value = false
  }
}

function openCreateRepo() {
  createRepoForm.value = {
    name: '', description: '', kind: 'project',
    defaultBranch: 'main', sourceType: 'empty', gitUrl: '',
  }
  showCreateRepo.value = true
}

async function handleCreateRepo() {
  if (!company.value) return
  const f = createRepoForm.value
  if (!f.name.trim()) {
    ElMessage.warning('请填写仓名'); return
  }
  if (f.sourceType === 'git-url' && !f.gitUrl.trim()) {
    ElMessage.warning('选了 git URL 方式,请填写 URL'); return
  }
  const personId = identityStore.personId
  if (!personId) {
    ElMessage.error('未识别当前操作人 (identityStore.personId 为空)'); return
  }
  creatingRepo.value = true
  try {
    const created = await createCodeRepo(company.value.id, {
      name: f.name.trim(),
      description: f.description.trim() || undefined,
      kind: f.kind,
      defaultBranch: f.defaultBranch.trim() || undefined,
      createdByPersonId: personId,
      source: f.sourceType === 'empty'
        ? { type: 'empty' }
        : { type: 'git-url', url: f.gitUrl.trim() },
    })
    codeRepos.value.unshift(created)
    ElMessage.success('仓已创建')
    showCreateRepo.value = false
  } catch (err: any) {
    ElMessage.error(err?.response?.data?.message ?? err?.message ?? '创建仓失败')
  } finally {
    creatingRepo.value = false
  }
}

async function handleDeleteRepo(r: CodeRepoDTO) {
  if (!company.value) return
  await ElMessageBox.confirm(
    `确认删除仓「${r.name}」？\n注意：物理 bare repo (${r.bareRepoPath}) 不会被删除，只解除 DB 记录。需要彻底清掉文件请运维手动处理。`,
    '删除仓',
    { confirmButtonText: '删除', cancelButtonText: '取消', type: 'warning' },
  )
  try {
    await deleteCodeRepo(company.value.id, r.id)
    codeRepos.value = codeRepos.value.filter((x) => x.id !== r.id)
    ElMessage.success('已删除')
  } catch (err: any) {
    ElMessage.error(err?.response?.data?.message ?? err?.message ?? '删除失败')
  }
}

const REPO_KIND_LABEL: Record<string, string> = {
  standard: '标准库', project: '项目仓', docs: '文档仓', archive: '归档仓',
}
function repoKindLabel(k: string) { return REPO_KIND_LABEL[k] ?? k }
function repoKindType(k: string): 'success' | 'primary' | 'info' | 'warning' {
  if (k === 'standard') return 'success'
  if (k === 'docs')     return 'warning'
  if (k === 'archive')  return 'info'
  return 'primary'
}

// ── M2 Dashboard ────────────────────────────────────────────────────────────
const dashboardData          = ref<CompanyDashboardDTO | null>(null)
const dashboardLoading       = ref(false)        // true 时表示初次加载（尚无数据）
const dashboardRefreshing    = ref(false)        // true 时表示后台正在刷新
const dashboardLastFetchedAt = ref<number | null>(null)
let dashboardTimer: ReturnType<typeof setInterval> | null = null

async function loadDashboard(manual: boolean) {
  const id = route.params.id as string
  if (!id) return
  if (dashboardData.value) {
    dashboardRefreshing.value = true
  } else {
    dashboardLoading.value = true
  }
  try {
    dashboardData.value = await getCompanyDashboard(id)
    dashboardLastFetchedAt.value = Date.now()
  } catch (err: any) {
    if (manual) ElMessage.error(`加载看板失败：${err?.message ?? err}`)
  } finally {
    dashboardLoading.value = false
    dashboardRefreshing.value = false
  }
}

onMounted(async () => {
  loading.value = true
  try {
    await store.fetchOne(route.params.id as string)
  } finally {
    loading.value = false
  }
  // 默认 tab 是 dashboard，立即加载一次 + 启动 30s 轮询
  loadDashboard(false)
  dashboardTimer = setInterval(() => {
    if (activeMainTab.value === 'dashboard') loadDashboard(false)
  }, 30_000)
})

onUnmounted(() => {
  if (dashboardTimer) clearInterval(dashboardTimer)
  dashboardTimer = null
})

// ── M3.2: 看板里点"我已解决,重新尝试"把 blocked todo 拉回 pending ────────
async function handleRetryBlockedTodo(todoId: string) {
  const todo = dashboardData.value?.todos.find((t) => t.id === todoId)
  if (!todo) return
  try {
    await updateTodoStatus(todo.personId, todoId, 'pending')
    ElMessage.success('已重新排入队列,worker 下一轮会重新尝试')
    await loadDashboard(true)
  } catch (err: any) {
    ElMessage.error(err?.message ?? '重试失败')
  }
}

// ── M2.5: Skill tab ──────────────────────────────────────────────────────
const skills = ref<CompanySkillSummary[]>([])
const loadingSkills = ref(false)
const showSkillDetail = ref(false)
const selectedSkill = ref<CompanySkillDetail | null>(null)

async function loadSkills() {
  const cid = company.value?.id
  if (!cid) return
  loadingSkills.value = true
  try {
    skills.value = await listCompanySkills(cid)
  } catch (err: any) {
    ElMessage.error(err?.message ?? '加载 Skill 失败')
  } finally {
    loadingSkills.value = false
  }
}

async function openSkillDetail(s: CompanySkillSummary) {
  const cid = company.value?.id
  if (!cid) return
  selectedSkill.value = { ...s, content: '' }
  showSkillDetail.value = true
  try {
    selectedSkill.value = await readCompanySkill(cid, s.id)
  } catch (err: any) {
    ElMessage.error(err?.message ?? '加载 SKILL.md 失败')
  }
}

watch(activeMainTab, (tab) => {
  if (tab === 'skills' && !skills.value.length) void loadSkills()
})
</script>

<style scoped>
.company-detail {
  padding: var(--space-6) var(--space-8);
  /* UI-v4: 去限宽, 宽屏自适应 */
}

/* Header */
.detail-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: var(--space-6);
}
.header-left { display: flex; align-items: center; gap: var(--space-3); }
.breadcrumb { display: flex; align-items: center; gap: var(--space-2); font-size: 14px; }
.breadcrumb-link { color: var(--color-primary); cursor: pointer; }
.breadcrumb-link:hover { text-decoration: underline; }
.breadcrumb-sep { color: var(--color-text-tertiary); }
.header-actions { display: flex; gap: var(--space-2); }

/* Layout: UX 重排后单列全宽 */
.detail-layout { display: block; }

/* Hero 卡 (替代原左侧常驻面板) */
.company-hero {
  display: flex;
  align-items: flex-start;
  gap: var(--space-4);
  padding: var(--space-5) var(--space-6);
  margin-bottom: var(--space-5);
}
.company-hero .company-logo-xl { width: 56px; height: 56px; flex-shrink: 0; }
.hero-title-row { display: flex; align-items: center; gap: var(--space-2); flex-wrap: wrap; }
.hero-desc {
  margin: var(--space-2) 0;
  overflow: hidden; display: -webkit-box;
  -webkit-line-clamp: 2; -webkit-box-orient: vertical;
}
.hero-actions { display: flex; gap: var(--space-2); flex-shrink: 0; }

/* Profile panel */
.profile-panel {
  background: var(--color-bg-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  padding: var(--space-6);
  position: sticky;
  top: var(--space-6);
}
.profile-hero {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  margin-bottom: var(--space-5);
  padding-bottom: var(--space-5);
  border-bottom: 1px solid var(--color-border);
}
.company-logo-xl {
  width: 72px;
  height: 72px;
  border-radius: var(--radius-lg);
  background: var(--color-primary-bg);
  display: flex;
  align-items: center;
  justify-content: center;
  margin-bottom: var(--space-3);
  overflow: hidden;
}
.logo-img { width: 100%; height: 100%; object-fit: cover; }
.logo-placeholder { font-size: 36px; color: var(--color-primary); }
.hero-name { font-size: 18px; font-weight: 700; color: var(--color-text-primary); margin: 0 0 4px; }
.hero-industry { font-size: 13px; color: var(--color-text-secondary); margin-bottom: var(--space-3); }
.hero-tags { display: flex; flex-wrap: wrap; gap: var(--space-2); justify-content: center; }

.info-section { margin-bottom: var(--space-4); }
.info-section-title {
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.6px;
  color: var(--color-text-tertiary);
  margin-bottom: var(--space-2);
}
.company-desc { font-size: 13px; color: var(--color-text-secondary); line-height: 1.6; margin: 0; }
/* Composition visualization */
.composition-bars {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-bottom: var(--space-3);
}

.comp-bar-row {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}

.comp-bar-label {
  font-size: 11px;
  font-weight: 600;
  width: 36px;
  flex-shrink: 0;
}

.comp-bar-track {
  flex: 1;
  height: 6px;
  background: var(--color-border-light);
  border-radius: 3px;
  overflow: hidden;
}

.comp-bar-fill {
  height: 100%;
  border-radius: 3px;
  transition: width 0.5s ease;
  min-width: 2px;
}

.comp-bar-count {
  font-size: 11px;
  color: var(--color-text-tertiary);
  width: 16px;
  text-align: right;
  flex-shrink: 0;
}

.comp-role-summary {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.comp-role-chip {
  font-size: 11px;
  font-weight: 500;
  padding: 2px 8px;
  border-radius: var(--radius-full);
  border: 1px solid;
}

.comp-role-chip.owner  { color: #E11D48; background: rgba(225,29,72,.08);  border-color: rgba(225,29,72,.2); }
.comp-role-chip.admin  { color: #D97706; background: rgba(217,119,6,.08);  border-color: rgba(217,119,6,.2); }
.comp-role-chip.member { color: var(--color-text-secondary); background: var(--color-border-light); border-color: var(--color-border); }

.meta-item { display: flex; justify-content: space-between; font-size: 13px; margin-bottom: 6px; }
.meta-label { color: var(--color-text-tertiary); }
.meta-value { color: var(--color-text-secondary); }

/* Main content */
.main-content {
  background: var(--color-bg-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  padding: var(--space-6);
}
.section-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: var(--space-5);
}
.section-title { font-size: 15px; font-weight: 600; color: var(--color-text-primary); margin: 0; }
.section-actions { display: flex; gap: var(--space-2); }

.empty-members { padding: var(--space-8) 0; }

/* Members list */
.members-list { display: flex; flex-direction: column; gap: 2px; }
.member-row {
  display: flex;
  align-items: center;
  gap: var(--space-4);
  padding: var(--space-3) var(--space-4);
  border-radius: var(--radius-sm);
  transition: background var(--transition-fast);
}
.member-row:hover { background: var(--color-border-light); }

.member-identity { display: flex; align-items: center; gap: var(--space-3); flex: 1; min-width: 0; }
.member-avatar {
  width: 36px;
  height: 36px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.member-avatar-text { font-size: 14px; font-weight: 600; }
.member-info { min-width: 0; }
.member-name {
  font-size: 14px;
  font-weight: 500;
  color: var(--color-text-primary);
  display: flex;
  align-items: center;
  gap: var(--space-2);
}
.member-title-tag { font-size: 11px; }
.member-sub { font-size: 12px; color: var(--color-text-secondary); }

.member-tags { display: flex; gap: var(--space-2); flex-shrink: 0; }
.type-tag { color: white !important; border: none !important; font-size: 11px; font-weight: 600; }

.member-status {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--color-text-tertiary);
  min-width: 80px;
  flex-shrink: 0;
}
.status-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex-shrink: 0;
}
.status-dot.status-idle       { background: var(--color-success); }
.status-dot.status-busy       { background: var(--color-warning); animation: pulse 1.5s infinite; }
.status-dot.status-reflecting { background: #8B5CF6; }
.status-dot.status-wandering  { background: var(--color-text-tertiary); }
.status-dot.status-offline    { background: var(--color-border); }

@keyframes pulse {
  0%, 100% { opacity: 1; }
  50%       { opacity: 0.4; }
}

.member-actions { display: flex; gap: 2px; flex-shrink: 0; }

.loading-center {
  padding: var(--space-8);
  max-width: 800px;
  margin: 0 auto;
}

/* ── Tab bar ─────────────────────────────────────────────────────────────── */
.tab-bar {
  display: flex;
  gap: var(--space-1);
  margin-bottom: var(--space-5);
  flex-wrap: wrap;
}
.tab-btn {
  padding: 8px 16px;
  background: transparent;
  border: 1px solid transparent;
  cursor: pointer;
  font-size: 13px;
  color: var(--color-text-secondary);
  border-radius: var(--radius-full);
  transition: all var(--transition-fast);
}
.tab-btn:hover { color: var(--color-text-primary); background: var(--color-primary-bg); }
.tab-btn.active {
  color: var(--color-primary-dark);
  background: linear-gradient(120deg, rgba(99,102,241,.16), rgba(139,92,246,.10));
  border-color: rgba(99,102,241,.25);
  font-weight: 600;
}

/* ── Workspace config card ──────────────────────────────────────────────── */
.workspace-config-card {
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  padding: var(--space-3) var(--space-4);
  font-size: 13px;
  margin-bottom: var(--space-4);
}
.ws-config-row {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  flex-wrap: wrap;
}
.ws-label { color: var(--color-text-secondary); flex-shrink: 0; font-weight: 500; }
.ws-path { font-family: monospace; color: var(--color-text-primary); flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ws-actions { display: flex; gap: var(--space-1); flex-shrink: 0; }
.ws-derived-paths {
  margin-top: var(--space-2);
  padding-top: var(--space-2);
  border-top: 1px solid var(--color-border-light);
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
}
.ws-derived-item { display: flex; align-items: center; gap: var(--space-2); }
.ws-derived-label { font-size: 11px; color: var(--color-text-tertiary); min-width: 56px; }
.ws-derived-path { font-family: monospace; font-size: 12px; color: var(--color-text-secondary); background: var(--color-border-light); padding: 2px 6px; border-radius: 3px; }

/* ── Project list ────────────────────────────────────────────────────────── */
.projects-list { display: flex; flex-direction: column; gap: 2px; }
.project-row {
  display: flex;
  align-items: center;
  gap: var(--space-4);
  padding: var(--space-3) var(--space-4);
  border-radius: var(--radius-sm);
  transition: background var(--transition-fast);
}
.project-row:hover { background: var(--color-border-light); }
.project-info { flex: 1; min-width: 0; }
.project-name { font-size: 14px; font-weight: 500; color: var(--color-text-primary); }
.project-desc { font-size: 12px; color: var(--color-text-secondary); margin-top: 2px; }
.project-meta { display: flex; gap: var(--space-2); flex-shrink: 0; }
.project-actions { display: flex; gap: 2px; flex-shrink: 0; }

/* ── Doc list ────────────────────────────────────────────────────────────── */
.doc-list { display: flex; flex-direction: column; gap: 2px; }
.doc-row {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-sm);
  transition: background var(--transition-fast);
}
.doc-row:hover { background: var(--color-border-light); }
.doc-title { flex: 1; font-size: 14px; color: var(--color-text-primary); }
.doc-actions { display: flex; gap: 2px; }

/* ── M2.5: Skill tab ───────────────────────────────────────────────────── */
.skills-header { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 16px; }
.skills-title { font-size: 18px; margin: 0; color: var(--color-text-primary); }
.skills-hint { font-size: 12px; color: var(--color-text-secondary); margin: 4px 0 0; }
.skills-empty { text-align: center; padding: 40px; color: var(--color-text-tertiary); font-size: 14px; }
.skills-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 12px; }
.skill-card {
  background: var(--color-bg-elevated);
  border: 1px solid var(--color-border-light);
  border-radius: 8px;
  padding: 14px;
  cursor: pointer;
  transition: all 0.15s;
}
.skill-card:hover { border-color: var(--el-color-primary); box-shadow: 0 2px 8px rgba(64, 158, 255, 0.1); }
.skill-card-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 4px; }
.skill-name { font-weight: 600; color: var(--color-text-primary); }
.skill-id { font-size: 11px; font-family: monospace; color: var(--color-text-tertiary); margin-bottom: 6px; }
.skill-desc { font-size: 13px; color: var(--color-text-secondary); line-height: 1.5; margin-bottom: 6px; }
.skill-trigger { font-size: 12px; color: var(--color-text-tertiary); margin-bottom: 6px; }
.skill-tags { display: flex; flex-wrap: wrap; gap: 4px; }
.skill-detail-meta { font-size: 12px; color: var(--color-text-tertiary); margin-bottom: 8px; }
.skill-detail-desc { font-size: 14px; color: var(--color-text-primary); margin: 8px 0; }
.skill-detail-trigger { font-size: 13px; color: var(--color-text-secondary); margin-bottom: 12px; }
.skill-detail-content {
  background: var(--color-bg-secondary);
  border: 1px solid var(--color-border-light);
  border-radius: 6px;
  padding: 12px;
  font-size: 12px;
  font-family: monospace;
  white-space: pre-wrap;
  max-height: 60vh;
  overflow: auto;
  color: var(--color-text-primary);
}

/* M4.3 / M4.4 archive UI */
.archive-hits {
  margin-top: 12px;
  padding: 10px 12px;
  background: var(--color-bg-secondary);
  border: 1px solid var(--color-border-light);
  border-radius: 6px;
}
.archive-hits-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 13px;
  margin-bottom: 8px;
  color: var(--color-text-secondary);
}
.archive-hit-row {
  display: flex;
  gap: 8px;
  align-items: center;
  font-size: 12px;
  padding: 3px 0;
  color: var(--color-text-primary);
}
.hit-title { font-weight: 500; flex-shrink: 0; }
.hit-snippet { color: var(--color-text-tertiary); flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.archive-detail {
  font-size: 13px;
  color: var(--color-text-primary);
}
.archive-section-title {
  font-weight: 600;
  font-size: 14px;
  margin: 16px 0 8px;
  color: var(--color-text-primary);
}
.archive-meta-row {
  display: flex;
  gap: 6px;
  align-items: center;
  margin: 4px 0;
  color: var(--color-text-secondary);
}
.archive-tag {
  font-family: 'SF Mono', Menlo, Consolas, monospace;
  font-size: 12px;
  background: var(--color-bg-secondary);
  padding: 1px 6px; border-radius: 3px;
  color: var(--color-text-primary);
}
.archive-tag-hint { color: var(--color-text-tertiary); font-size: 11px; margin-left: 6px; }

.archive-empty {
  color: var(--color-text-tertiary);
  font-size: 12px;
  padding: 8px 0;
}
.archive-row {
  display: flex;
  gap: 8px;
  align-items: center;
  padding: 6px 0;
  border-bottom: 1px dashed var(--color-border-light);
}
.archive-row-name { flex: 1; }
.archive-row-meta { font-size: 11px; color: var(--color-text-tertiary); }
.archive-manifest-path {
  font-family: monospace;
  font-size: 11px;
  color: var(--color-text-secondary);
  background: var(--color-bg-secondary);
  padding: 2px 6px;
  border-radius: 3px;
}

/* M5.3 Phase 2: 代码 / 资源仓 列表 */
.section-hint {
  font-size: 12px;
  color: var(--color-text-tertiary);
  margin: 4px 0 0;
  line-height: 1.5;
}
.section-hint strong { color: var(--color-text-secondary); }
.repo-list { display: flex; flex-direction: column; gap: 8px; margin-top: 12px; }
.repo-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  padding: 12px;
  background: var(--color-bg-elevated);
  border: 1px solid var(--color-border-light);
  border-radius: 8px;
  transition: border-color 0.15s;
}
.repo-row:hover { border-color: var(--el-color-primary); }
.repo-info { flex: 1; min-width: 0; }
.repo-name-line { display: flex; gap: 8px; align-items: center; margin-bottom: 4px; }
.repo-name { font-weight: 600; color: var(--color-text-primary); }
.repo-desc { font-size: 13px; color: var(--color-text-secondary); margin: 4px 0; }
.repo-meta { font-size: 11px; color: var(--color-text-tertiary); }
.repo-path, .repo-meta code {
  font-family: 'SF Mono', Menlo, Consolas, monospace;
  background: var(--color-bg-secondary);
  padding: 1px 5px;
  border-radius: 3px;
  font-size: 11px;
}
.repo-actions { flex-shrink: 0; }

/* M5.3 Phase 2: 项目详情关联仓卡片 */
.project-repos-card {
  border: 1px solid var(--color-border-light);
  border-radius: 8px;
  padding: 12px 14px;
  margin-bottom: 8px;
  background: var(--color-bg-secondary);
}
.project-repos-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 8px;
}
.project-repos-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--color-text-primary);
}
.project-repos-loading { padding: 4px 0; }
.project-repos-empty {
  padding: 8px 0;
  font-size: 12px;
  color: var(--color-text-tertiary);
  line-height: 1.6;
}
.project-repo-rows { display: flex; flex-direction: column; gap: 6px; }
.project-repo-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 8px 10px;
  background: var(--color-bg-elevated);
  border: 1px solid var(--color-border-light);
  border-radius: 6px;
  gap: 8px;
}
.prr-info {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: 1;
  min-width: 0;
  flex-wrap: wrap;
}
.prr-name {
  font-weight: 600;
  color: var(--color-text-primary);
  font-size: 13px;
}
.prr-path {
  font-family: 'SF Mono', Menlo, Consolas, monospace;
  font-size: 11px;
  color: var(--color-text-tertiary);
  background: var(--color-bg-secondary);
  padding: 1px 5px;
  border-radius: 3px;
  word-break: break-all;
}
.prr-actions { flex-shrink: 0; }

/* M5.3 Phase 3: 需求 (公司级 tab + 项目内卡片) */
.req-filters {
  display: flex;
  gap: 8px;
  align-items: center;
  margin: 8px 0 16px;
  flex-wrap: wrap;
}
.req-groups { display: flex; flex-direction: column; gap: 14px; }
.req-group {
  border: 1px solid var(--color-border-light);
  border-radius: 8px;
  background: var(--color-bg-elevated);
  overflow: hidden;
}
.req-group-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  background: var(--color-bg-secondary);
  border-bottom: 1px solid var(--color-border-light);
  font-size: 13px;
}
.req-group-count {
  font-size: 11px;
  color: var(--color-text-tertiary);
}
.req-rows { display: flex; flex-direction: column; }
.req-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 10px 14px;
  border-top: 1px solid var(--color-border-light);
  cursor: pointer;
  transition: background 0.1s;
  gap: 12px;
}
.req-row:first-child { border-top: none; }
.req-row:hover { background: var(--color-bg-secondary); }
.req-row-main {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: 1;
  min-width: 0;
}
.req-title {
  font-weight: 500;
  color: var(--color-text-primary);
  font-size: 13px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.req-project {
  color: var(--color-text-tertiary);
  font-size: 12px;
}
.req-standalone-tag { margin-left: 4px; }
.req-row-meta {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
  font-size: 11px;
  color: var(--color-text-tertiary);
}
.req-time { font-size: 11px; color: var(--color-text-tertiary); }

/* 项目详情里的需求卡片 */
.project-reqs-card {
  border: 1px solid var(--color-border-light);
  border-radius: 8px;
  padding: 12px 14px;
  margin-top: 8px;
  background: var(--color-bg-secondary);
}
.project-reqs-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 8px;
}
.project-reqs-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--color-text-primary);
}
.project-reqs-loading { padding: 4px 0; }
.project-reqs-empty {
  padding: 8px 0;
  font-size: 12px;
  color: var(--color-text-tertiary);
  line-height: 1.6;
}
.project-req-rows { display: flex; flex-direction: column; gap: 6px; }
.project-req-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 8px 10px;
  background: var(--color-bg-elevated);
  border: 1px solid var(--color-border-light);
  border-radius: 6px;
  gap: 8px;
  cursor: pointer;
  transition: border-color 0.1s;
}
.project-req-row:hover { border-color: var(--el-color-primary); }
.prr-main { display: flex; align-items: center; gap: 8px; flex: 1; min-width: 0; }
.prr-title {
  font-size: 13px;
  color: var(--color-text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.prr-meta {
  display: flex;
  gap: 8px;
  align-items: center;
  flex-shrink: 0;
  font-size: 11px;
  color: var(--color-text-tertiary);
}
.prr-meta-item { white-space: nowrap; }

.form-help-text { font-size: 11px; color: var(--color-text-tertiary); margin-top: 4px; line-height: 1.5; }

/* M5.x 公司模型配置 */
.llm-cfg-list { display: flex; flex-direction: column; gap: 8px; margin-top: 12px; }
.llm-cfg-row {
  display: flex; justify-content: space-between; align-items: flex-start;
  padding: 12px;
  background: var(--color-bg-elevated);
  border: 1px solid var(--color-border-light);
  border-radius: 8px;
  gap: 12px;
}
.llm-cfg-info { flex: 1; min-width: 0; }
.llm-cfg-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 6px; }
.llm-cfg-label { font-weight: 600; color: var(--color-text-primary); font-size: 14px; }
.llm-cfg-model {
  font-family: 'SF Mono', Menlo, Consolas, monospace; font-size: 12px;
  background: var(--color-bg-secondary); padding: 1px 6px; border-radius: 3px;
}
.llm-cfg-meta { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 12px; color: var(--color-text-tertiary); }
.llm-cfg-baseurl {
  font-family: 'SF Mono', Menlo, Consolas, monospace; font-size: 11px;
  color: var(--color-text-secondary);
}
.llm-cfg-notes { color: var(--color-text-secondary); }
.llm-cfg-actions { flex-shrink: 0; display: flex; gap: 4px; }
</style>
