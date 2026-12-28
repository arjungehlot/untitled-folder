import type { ComponentType } from 'react';
import type { CellType } from '@/components/Cell';
import type { Col } from '@/components/DataTable';

export interface Field { name: string; label: string; type?: 'text' | 'textarea' | 'number' | 'date' | 'month' | 'select' | 'lookup' | 'checkbox' | 'email' | 'url'; required?: boolean; options?: string[]; lookup?: string; params?: Record<string, string>; defaultValue?: any; hint?: string; wide?: boolean; section?: string; min?: number; max?: number; int?: boolean; perm?: string; when?: (v: any) => boolean; lockOnEdit?: boolean }
export interface LineCol { name: string; label: string; type: 'lookup' | 'number' | 'text' | 'checkbox' | 'readonly' | 'date'; lookup?: string; params?: Record<string, string>; width?: string; required?: boolean; defaultValue?: any; cell?: CellType }
export interface Lines { name: string; title: string; columns: LineCol[]; /** Rows come from a source document and cannot be added by hand. */ prefill?: { from: string; type: string; params?: (v: any) => Record<string, string> }; pricing?: 'purchase' | 'sale'; optional?: boolean; min?: number; hint?: string }
export interface Action { name: string; label: string; when?: (r: any) => boolean; perm: string; variant?: 'primary' | 'outline' | 'dangerOutline'; fields?: Field[]; confirm?: string; goto?: string }
export interface Next { label: string; perm: string; when: (r: any) => boolean; to: (r: any) => string }
export interface Detail { name: string; label: string; type?: CellType; when?: (r: any) => boolean }
export interface Table { title: string; name: string; columns: Col[]; when?: (r: any) => boolean }
export interface Resource {
  path: string; api: string; module: string; title: string; singular: string; hint?: string; columns: Col[]; filters?: { name: string; label: string; options?: string[]; lookup?: string }[]; dates?: boolean; defaultSort?: string;
  fields?: Field[]; lines?: Lines; form?: ComponentType<{ id?: string }>; noEdit?: boolean; readOnly?: boolean; editable?: (r: any) => boolean; removable?: (r: any) => boolean; actions?: Action[]; next?: Next[]; pdfs?: { type: string; label: string; perm?: string; when?: (r: any) => boolean }[];
  name?: (r: any) => string; status?: string; detail?: Detail[]; tables?: Table[]; totals?: boolean; extra?: ComponentType<{ record: any; reload: () => void }>; toolbar?: ComponentType<{ reload: () => void }>; noDetail?: boolean; createPerm?: string; query?: Record<string, string>; presets?: { label: string; params: Record<string, string> }[];
}
