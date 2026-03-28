/**
 * 通用基础类型
 */

export interface BaseEntity {
  id: string
  createdAt: Date
  updatedAt: Date
}

export interface PaginationQuery {
  page?: number
  limit?: number
}

export interface PaginatedResult<T> {
  data: T[]
  total: number
  page: number
  limit: number
}

export interface ApiResponse<T = void> {
  success: boolean
  data?: T
  message?: string
  error?: string
}
