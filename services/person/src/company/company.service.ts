import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common'
import { IStore } from '../storage/store.interface'
import { toCompanyDto, toCompanyWithMembersDto, toMemberDto } from './company.mapper'
import type { CreateCompanyDto } from './dto/create-company.dto'
import type { AddMemberDto, UpdateCompanyDto, UpdateMemberDto } from './dto/update-company.dto'

@Injectable()
export class CompanyService {
  constructor(@Inject(IStore) private readonly store: IStore) {}

  // ─── Company CRUD ──────────────────────────────────────────────────────────

  async create(dto: CreateCompanyDto) {
    const company = await this.store.createCompany({
      name: dto.name,
      description: dto.description,
      industry: dto.industry,
      logoUrl: dto.logoUrl,
    })
    return toCompanyDto(company, 0)
  }

  async findAll() {
    const companies = await this.store.findCompanies()
    return companies.map(c => toCompanyDto(c, 0))
  }

  async findOne(id: string) {
    const company = await this.store.findCompany(id)
    if (!company) throw new NotFoundException(`Company ${id} not found`)
    return toCompanyWithMembersDto(company)
  }

  async update(id: string, dto: UpdateCompanyDto) {
    await this.assertExists(id)
    const company = await this.store.updateCompany(id, {
      ...(dto.name !== undefined && { name: dto.name }),
      ...(dto.description !== undefined && { description: dto.description }),
      ...(dto.industry !== undefined && { industry: dto.industry }),
      ...(dto.logoUrl !== undefined && { logoUrl: dto.logoUrl }),
      ...(dto.status !== undefined && { status: dto.status }),
    })
    return toCompanyDto(company)
  }

  async remove(id: string) {
    await this.assertExists(id)
    await this.store.deleteCompany(id)
  }

  // ─── Member management ─────────────────────────────────────────────────────

  async getMembers(companyId: string) {
    const company = await this.store.findCompany(companyId)
    if (!company) throw new NotFoundException(`Company ${companyId} not found`)
    return company.members.map(m => toMemberDto(m, m.person))
  }

  async addMember(companyId: string, dto: AddMemberDto) {
    await this.assertExists(companyId)
    await this.assertPersonExists(dto.personId)

    const existing = await this.store.findMember(companyId, dto.personId)
    if (existing) throw new ConflictException(`Person ${dto.personId} is already a member of Company ${companyId}`)

    const member = await this.store.addMember({
      companyId,
      personId: dto.personId,
      role: dto.role ?? 'member',
      title: dto.title,
    })

    // Need person for DTO — fetch basic info
    const company = await this.store.findCompany(companyId)
    const personData = company!.members.find(m => m.id === member.id)
    if (!personData) throw new NotFoundException(`Member data not found after creation`)
    return toMemberDto(personData, personData.person)
  }

  async updateMember(companyId: string, memberId: string, dto: UpdateMemberDto) {
    await this.assertMemberBelongsToCompany(companyId, memberId)
    const member = await this.store.updateMember(memberId, {
      ...(dto.role !== undefined && { role: dto.role }),
      ...(dto.title !== undefined && { title: dto.title }),
    })

    // Re-fetch with person data
    const company = await this.store.findCompany(companyId)
    const memberData = company!.members.find(m => m.id === member.id)
    if (!memberData) throw new NotFoundException(`Member data not found`)
    return toMemberDto(memberData, memberData.person)
  }

  async removeMember(companyId: string, memberId: string) {
    await this.assertMemberBelongsToCompany(companyId, memberId)
    await this.store.removeMember(memberId)
  }

  // ─── Internal helpers ──────────────────────────────────────────────────────

  private async assertExists(id: string) {
    const c = await this.store.findCompany(id)
    if (!c) throw new NotFoundException(`Company ${id} not found`)
  }

  private async assertPersonExists(personId: string) {
    const p = await this.store.findPersonBasic(personId)
    if (!p) throw new NotFoundException(`Person ${personId} not found`)
  }

  private async assertMemberBelongsToCompany(companyId: string, memberId: string) {
    const member = await this.store.findMemberById(memberId)
    if (!member || member.companyId !== companyId) {
      throw new NotFoundException(`Member ${memberId} not found in Company ${companyId}`)
    }
    return member
  }
}
