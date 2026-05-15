export type WorkspaceReviewDecision = 'approved' | 'changes_requested' | 'rejected'
export type WorkspacePushRequestStatus = 'open' | 'approved' | 'merged' | 'rejected'
export interface WorkspaceReviewPolicyDTO {
  minReviewers: number
  reviewerPersonIds: string[]
  mergerPersonIds: string[]
}

export interface WorkspaceSyncDTO {
  personId: string
  fromRef?: string
}

export interface WorkspaceSyncResultDTO {
  companyId: string
  personId: string
  fromRef: string
  workspaceSnapshotId: string
  baseSnapshotId: string
  syncedAt: Date
}

export interface WorkspaceCommitDTO {
  personId: string
  projectPath: string
  branch: string
  message: string
  changedFiles: string[]
  taskId: string
}

export interface WorkspaceCommitResultDTO {
  id: string
  companyId: string
  personId: string
  projectPath: string
  branch: string
  message: string
  changedFiles: string[]
  taskId: string
  createdAt: Date
}

export interface CreateWorkspacePushRequestDTO {
  personId: string
  projectPath: string
  sourceBranch: string
  targetRef?: string
  taskId: string
  summary: string
}

export interface WorkspacePushRequestDTO {
  id: string
  companyId: string
  personId: string
  projectPath: string
  sourceBranch: string
  targetRef: string
  taskId: string
  summary: string
  status: WorkspacePushRequestStatus
  reviewComment?: string
  reviewedByPersonId?: string
  mergedByPersonId?: string
  taskName?: string
  personName?: string
  reviewedByPersonName?: string
  mergedByPersonName?: string
  reviewPolicy?: WorkspaceReviewPolicyDTO
  createdAt: Date
  reviewedAt?: Date
  mergedAt?: Date
}

export interface WorkspaceReviewDTO {
  id: string
  companyId: string
  pushRequestId: string
  reviewerPersonId: string
  decision: WorkspaceReviewDecision
  comment?: string
  createdAt: Date
  reviewerPersonName?: string
}

export interface ReviewWorkspacePushRequestDTO {
  reviewerPersonId: string
  decision: WorkspaceReviewDecision
  comment?: string
}

export interface MergeWorkspacePushRequestDTO {
  mergedByPersonId: string
}

export interface MergeWorkspacePushRequestResultDTO extends WorkspacePushRequestDTO {
  sharedSnapshotId: string
  mergedRef: string
  /** M3.4: 交付物清单 JSON 在磁盘上的绝对路径 (失败时不返回) */
  deliveryManifestPath?: string
}

export interface WorkspaceGlobalPushRequestDTO extends WorkspacePushRequestDTO {
  companyName: string
}
