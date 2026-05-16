/**
 * Project 模块共享类型 (Phase P1 + M0.5)
 *
 * 项目（Project）是公司共享工作空间中的核心工作单元。
 *
 * M0.5 起改为 git 单轨制:
 *   - 项目内容存放在 git bare repo (公司共享单一事实源)
 *   - 每个 Person 有独立的 git working copy ({root}/worker/{personId}/{projectName}/)
 *   - 编辑通过文件 API 写入 worker copy
 *   - 提交进入共享空间通过 workspace-pr 工具 → PR → review → merge
 *
 * 已删除的类型(M0.5):
 *   - ProjectDocumentDTO (DB 文档表已废止)
 *   - CreateProjectDocumentDTO / UpdateProjectDocumentDTO
 *   - PersonalProjectCopyDTO / PersonalDocumentDTO / UpdatePersonalDocumentDTO
 *   - CloneProjectDTO / CloneProjectResultDTO
 *   - DocumentDiffDTO (PR Diff 现在直接走 git diff)
 */

// ─── Project ──────────────────────────────────────────────────────────────────

export type ProjectStatus = 'active' | 'archived'

export interface ProjectDTO {
  id: string
  companyId: string
  name: string
  description?: string
  status: ProjectStatus
  createdByPersonId: string
  /**
   * 项目内文件数量。M0.5 之前是 ProjectDocument 表的行数;现在不再立即统计(留 0,
   * 后续可通过 listProjectFiles API 取实际值)。
   */
  documentCount: number
  /** M5.3 Phase 5: 归档时打的 git tag (例: project/myapp/2026-05-16); active 项目无此字段 */
  archiveTagName?: string
  pmPersonId?: string
  createdAt: Date
  updatedAt: Date
}

export interface CreateProjectDTO {
  name: string
  description?: string
  createdByPersonId: string
}

export interface UpdateProjectDTO {
  name?: string
  description?: string
  status?: ProjectStatus
}

// ─── M0.5: Project Files API ─────────────────────────────────────────────────
//
// 取代旧的 ProjectDocument / PersonalDocument 双轨制。
// 所有读/写都走 personId 的 git working copy;写入后需通过 workspace-pr 工具创建 PR。

export interface ProjectFileEntryDTO {
  /** 文件名(目录最后一段) */
  name: string
  /** 文件还是目录 */
  type: 'file' | 'dir'
  /** 相对项目根的相对路径 */
  path: string
  /** 文件字节数(目录为 0) */
  size: number
  /** 最后修改时间(magnetom 文件系统) */
  modifiedAt: Date | null
}

export interface ProjectFilesListDTO {
  /** 当前列表的相对路径(对应请求 query.path) */
  path: string
  /** 工作副本的绝对磁盘路径(供前端展示) */
  workspacePath?: string
  entries: ProjectFileEntryDTO[]
}

export interface ProjectFileContentDTO {
  path: string
  content: string
}

export interface WriteProjectFileDTO {
  personId: string
  path: string
  content: string
}

export interface WriteProjectFileResultDTO {
  path: string
  workspacePath: string
  bytesWritten: number
}

// ─── PR Diff (M0.5: 单轨 git diff) ───────────────────────────────────────────

export interface WorkspacePRDiffDTO {
  pushRequestId: string
  projectId: string | null
  projectName: string | null
  mode: 'git'
  /** 文本形式的 git diff(unified) */
  gitDiff: string
  /** commit log oneline,从 baseRef..sourceBranch */
  commitLog: string
  sourceBranch: string
  targetRef: string
  error?: string
}
