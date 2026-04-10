/**
 * Project 模块共享类型 (Phase P1)
 *
 * 项目（Project）是公司共享工作空间中的核心工作单元。
 * AI Person 可以 clone 项目到个人工作空间，编辑文档，提交变更，发起 PR，由 Human 审核合并。
 *
 * 流程：
 *   公司创建 Project → Person clone → 编辑 PersonalDocument → Commit → PR → Review → Merge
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
  documentCount: number
  createdAt: Date
  updatedAt: Date
}

export interface ProjectDocumentDTO {
  id: string
  projectId: string
  title: string
  contentType: 'markdown' | 'text'
  content: string
  orderIndex: number
  createdByPersonId: string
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

export interface CreateProjectDocumentDTO {
  title: string
  contentType?: 'markdown' | 'text'
  content?: string
  orderIndex?: number
  createdByPersonId: string
}

export interface UpdateProjectDocumentDTO {
  title?: string
  content?: string
  contentType?: 'markdown' | 'text'
  orderIndex?: number
}

// ─── Personal Workspace Copy ──────────────────────────────────────────────────

export type PersonalProjectCopyStatus = 'active' | 'pr_submitted' | 'merged' | 'closed'

export interface PersonalProjectCopyDTO {
  id: string
  projectId: string
  projectName: string
  companyId: string
  companyName: string
  personId: string
  workspaceSnapshotId?: string
  branch: string
  status: PersonalProjectCopyStatus
  documentCount: number
  changedDocumentCount: number
  clonedAt: Date
  updatedAt: Date
}

export interface PersonalDocumentDTO {
  id: string
  copyId: string
  originalDocId?: string
  title: string
  contentType: 'markdown' | 'text'
  content: string
  hasChanges: boolean
  createdAt: Date
  updatedAt: Date
}

export interface CloneProjectDTO {
  personId: string
  taskId?: string
}

export interface CloneProjectResultDTO {
  copyId: string
  projectId: string
  personId: string
  branch: string
  workspaceSnapshotId: string
  documentCount: number
  clonedAt: Date
}

export interface UpdatePersonalDocumentDTO {
  title?: string
  content?: string
}

// ─── PR Diff ──────────────────────────────────────────────────────────────────

export interface DocumentDiffDTO {
  personalDocId: string
  originalDocId?: string
  title: string
  contentType: string
  originalContent: string   // 原始版本（空字符串代表新建文档）
  personalContent: string   // 个人修改版本
  isNew: boolean            // 新建的文档（原始不存在）
  isModified: boolean       // 内容有变化
}

export interface WorkspacePRDiffDTO {
  pushRequestId: string
  projectId: string
  projectName: string
  copyId: string
  changedDocuments: DocumentDiffDTO[]
  newDocuments: DocumentDiffDTO[]
  totalChanges: number
}
