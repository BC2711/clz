import { useCallback, useEffect, useMemo, useState } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Save } from 'lucide-react'
import { useForm } from 'react-hook-form'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { z } from 'zod'
import { ConfirmationDialog } from '../../components/inventory/ConfirmationDialog'
import { PageState } from '../../components/ui/PageState'
import { ApiError } from '../../services/api/client'
import {
  createInventoryItem,
  getInventoryCategories,
  getInventoryItem,
  getInventorySuppliers,
  getInventoryUnits,
  updateInventoryItem,
  type ItemCreatePayload,
} from '../../services/api/inventory'
import { usePermissions } from '../../context/usePermissions'

const stockLevelPattern = /^\d{1,14}(\.\d{1,6})?$/
const inventoryFormSchema = z
  .object({
    partNumber: z.string().trim().min(1, 'Enter a part number.').max(100),
    description: z.string().trim().min(1, 'Enter an item description.').max(300),
    categoryId: z.string(),
    unitId: z.string().min(1, 'Select a unit of measurement.'),
    minimumLevel: z
      .string()
      .trim()
      .regex(stockLevelPattern, 'Enter a non-negative number with up to 6 decimals.'),
    maximumLevel: z
      .string()
      .trim()
      .refine(
        (value) => value === '' || stockLevelPattern.test(value),
        'Enter a non-negative number with up to 6 decimals.',
      ),
    expiryDate: z.string(),
    supplierId: z.string(),
  })
  .superRefine((values, context) => {
    if (
      values.maximumLevel &&
      Number(values.maximumLevel) < Number(values.minimumLevel)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['maximumLevel'],
        message: 'Maximum stock level must not be below the minimum.',
      })
    }
  })

type InventoryFormValues = z.infer<typeof inventoryFormSchema>

const emptyValues: InventoryFormValues = {
  partNumber: '',
  description: '',
  categoryId: '',
  unitId: '',
  minimumLevel: '0',
  maximumLevel: '',
  expiryDate: '',
  supplierId: '',
}

export function InventoryFormPage() {
  const { itemId } = useParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { can } = usePermissions()
  const canViewSuppliers = can('suppliers:view')
  const isEditing = Boolean(itemId)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const itemQuery = useQuery({
    queryKey: ['inventory', 'item', itemId],
    queryFn: ({ signal }) => getInventoryItem(itemId!, signal),
    enabled: Boolean(itemId),
  })
  const categoriesQuery = useQuery({
    queryKey: ['inventory', 'categories', 'all'],
    queryFn: ({ signal }) => getInventoryCategories(true, signal),
  })
  const unitsQuery = useQuery({
    queryKey: ['inventory', 'units', 'all'],
    queryFn: ({ signal }) => getInventoryUnits(true, signal),
  })
  const suppliersQuery = useQuery({
    queryKey: ['inventory', 'suppliers'],
    queryFn: ({ signal }) => getInventorySuppliers(false, signal),
    enabled: canViewSuppliers,
  })

  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isDirty, isSubmitting },
  } = useForm<InventoryFormValues>({
    resolver: zodResolver(inventoryFormSchema),
    defaultValues: emptyValues,
    mode: 'onSubmit',
  })

  useEffect(() => {
    if (!itemQuery.data) return
    reset({
      partNumber: itemQuery.data.part_number,
      description: itemQuery.data.name,
      categoryId: itemQuery.data.category_id ?? '',
      unitId: itemQuery.data.unit_id,
      minimumLevel: String(itemQuery.data.minimum_stock_level),
      maximumLevel:
        itemQuery.data.maximum_stock_level === null
          ? ''
          : String(itemQuery.data.maximum_stock_level),
      expiryDate: itemQuery.data.expiry_date ?? '',
      supplierId: itemQuery.data.supplier_id ?? '',
    })
  }, [itemQuery.data, reset])

  const categories = useMemo(
    () => categoriesQuery.data ?? [],
    [categoriesQuery.data],
  )
  const units = useMemo(() => unitsQuery.data ?? [], [unitsQuery.data])
  const suppliers = useMemo(
    () => suppliersQuery.data ?? [],
    [suppliersQuery.data],
  )
  const activeCategoryIds = new Set(
    categories.filter((category) => category.is_active).map((category) => category.id),
  )
  const activeUnitIds = new Set(
    units.filter((unit) => unit.is_active).map((unit) => unit.id),
  )

  const cancelDiscard = useCallback(() => setConfirmDiscard(false), [])
  const confirmCancel = useCallback(() => navigate('/inventory'), [navigate])

  const onSubmit = async (values: InventoryFormValues) => {
    const payload: ItemCreatePayload = {
      part_number: values.partNumber.trim(),
      name: values.description.trim(),
      category_id: values.categoryId || null,
      unit_id: values.unitId,
      minimum_stock_level: Number(values.minimumLevel),
      maximum_stock_level: values.maximumLevel
        ? Number(values.maximumLevel)
        : null,
      expiry_date: values.expiryDate || null,
      supplier_id: canViewSuppliers
        ? values.supplierId || null
        : itemQuery.data?.supplier_id ?? null,
    }

    try {
      const savedItem = isEditing
        ? await updateInventoryItem(itemId!, payload)
        : await createInventoryItem(payload)
      await queryClient.invalidateQueries({ queryKey: ['inventory'] })
      navigate(`/inventory/${savedItem.id}`, {
        state: { successMessage: `Item ${isEditing ? 'updated' : 'created'} successfully.` },
      })
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        setError('partNumber', {
          type: 'server',
          message: error.message || 'This part number is already registered.',
        })
        return
      }
      setError('root', {
        type: 'server',
        message:
          error instanceof Error
            ? error.message
            : 'The inventory item could not be saved.',
      })
    }
  }

  const requestCancel = () => {
    if (isDirty) setConfirmDiscard(true)
    else navigate('/inventory')
  }

  if (isEditing && itemQuery.isPending) {
    return <PageState kind="loading" title="Loading inventory item" />
  }
  if (isEditing && itemQuery.isError) {
    return (
      <PageState
        kind="error"
        title="Inventory item could not be loaded"
        description={
          itemQuery.error instanceof Error
            ? itemQuery.error.message
            : 'The inventory item request failed.'
        }
      >
        <Link className="inventory-inline-link" to="/inventory">
          Return to inventory
        </Link>
      </PageState>
    )
  }
  if (isEditing && !itemQuery.data) {
    return (
      <PageState
        kind="error"
        title="Inventory item not found"
        description="The item may have been deactivated or removed."
      >
        <Link className="inventory-inline-link" to="/inventory">
          Return to inventory
        </Link>
      </PageState>
    )
  }

  const catalogsLoading =
    categoriesQuery.isPending || unitsQuery.isPending ||
    (canViewSuppliers && suppliersQuery.isPending)
  const catalogsError =
    categoriesQuery.error ?? unitsQuery.error ?? suppliersQuery.error

  if (catalogsLoading) {
    return <PageState kind="loading" title="Loading inventory catalogs" />
  }
  if (catalogsError) {
    return (
      <PageState
        kind="error"
        title="Inventory catalogs could not be loaded"
        description={
          catalogsError instanceof Error
            ? catalogsError.message
            : 'The catalog request failed.'
        }
      />
    )
  }

  return (
    <div className="page inventory-page">
      <div className="page-heading">
        <div>
          <div className="eyebrow">INVENTORY</div>
          <h1>{isEditing ? 'Edit inventory item' : 'Add inventory item'}</h1>
          <p>
            {isEditing
              ? 'Update the item master record.'
              : 'Register an item in the CLZ inventory.'}
          </p>
        </div>
        <Link className="inventory-back-link" to="/inventory">
          <ArrowLeft size={16} /> Back to inventory
        </Link>
      </div>

      <form className="inventory-form panel" onSubmit={handleSubmit(onSubmit)} noValidate>
        <div className="inventory-form__heading">
          <div>
            <h2>Item information</h2>
            <p>Stock quantities and locations are updated by stock transactions.</p>
          </div>
          <span className="inventory-form__required-note">* Required</span>
        </div>

        <div className="inventory-form__grid">
          <label className="inventory-field">
            <span>Part number <b>*</b></span>
            <input
              {...register('partNumber')}
              aria-invalid={Boolean(errors.partNumber)}
              autoComplete="off"
              placeholder="e.g. CLZ-FD-001"
            />
            {errors.partNumber?.message ? (
              <span className="inventory-field__error" role="alert">
                {errors.partNumber.message}
              </span>
            ) : (
              <span className="inventory-field__help">
                Must be unique across the inventory.
              </span>
            )}
          </label>

          <label className="inventory-field inventory-field--wide">
            <span>Item description <b>*</b></span>
            <input
              {...register('description')}
              aria-invalid={Boolean(errors.description)}
              placeholder="Enter a clear item description"
            />
            {errors.description?.message && (
              <span className="inventory-field__error" role="alert">
                {errors.description.message}
              </span>
            )}
          </label>

          <label className="inventory-field">
            <span>Category</span>
            <select {...register('categoryId')} aria-invalid={Boolean(errors.categoryId)}>
              <option value="">Uncategorized</option>
              {categories.map((category) => (
                <option
                  value={category.id}
                  key={category.id}
                  disabled={!category.is_active}
                >
                  {category.name}{category.is_active ? '' : ' (inactive)'}
                </option>
              ))}
            </select>
            {errors.categoryId?.message && (
              <span className="inventory-field__error" role="alert">
                {errors.categoryId.message}
              </span>
            )}
          </label>

          <label className="inventory-field">
            <span>Unit of measurement <b>*</b></span>
            <select {...register('unitId')} aria-invalid={Boolean(errors.unitId)}>
              <option value="">Select unit</option>
              {units.map((unit) => (
                <option
                  value={unit.id}
                  key={unit.id}
                  disabled={!unit.is_active}
                >
                  {unit.name}{unit.symbol ? ` (${unit.symbol})` : ''}{unit.is_active ? '' : ' (inactive)'}
                </option>
              ))}
            </select>
            {errors.unitId?.message && (
              <span className="inventory-field__error" role="alert">
                {errors.unitId.message}
              </span>
            )}
          </label>

          <label className="inventory-field">
            <span>Minimum stock level <b>*</b></span>
            <input
              {...register('minimumLevel')}
              type="number"
              min="0"
              step="0.000001"
              inputMode="decimal"
              aria-invalid={Boolean(errors.minimumLevel)}
            />
            {errors.minimumLevel?.message && (
              <span className="inventory-field__error" role="alert">
                {errors.minimumLevel.message}
              </span>
            )}
          </label>

          <label className="inventory-field">
            <span>Maximum stock level <small>Optional</small></span>
            <input
              {...register('maximumLevel')}
              type="number"
              min="0"
              step="0.000001"
              inputMode="decimal"
              aria-invalid={Boolean(errors.maximumLevel)}
            />
            {errors.maximumLevel?.message && (
              <span className="inventory-field__error" role="alert">
                {errors.maximumLevel.message}
              </span>
            )}
          </label>

          <label className="inventory-field">
            <span>Expiry date <small>Optional</small></span>
            <input {...register('expiryDate')} type="date" />
          </label>

          {canViewSuppliers ? (
            <label className="inventory-field">
              <span>Supplier <small>Optional</small></span>
              <select {...register('supplierId')}>
                <option value="">Not specified</option>
                {suppliers.map((supplier) => (
                  <option value={supplier.id} key={supplier.id}>
                    {supplier.name}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <div className="inventory-field">
              <span>Supplier</span>
              <span className="inventory-field__help">
                Supplier selection is not available to your account.
              </span>
            </div>
          )}

          {isEditing && itemQuery.data?.category_id && !activeCategoryIds.has(itemQuery.data.category_id) && (
            <span className="inventory-field__help">
              The current category is inactive and cannot be selected for new items.
            </span>
          )}
          {isEditing && itemQuery.data && !activeUnitIds.has(itemQuery.data.unit_id) && (
            <span className="inventory-field__help">
              The current unit is inactive; choose an active unit before saving.
            </span>
          )}
        </div>

        {errors.root?.message && (
          <div className="workflow-error" role="alert">{errors.root.message}</div>
        )}

        <div className="inventory-form__footer">
          <button
            className="inventory-button inventory-button--secondary"
            type="button"
            onClick={requestCancel}
          >
            Cancel
          </button>
          <button
            className="inventory-button inventory-button--primary"
            type="submit"
            disabled={isSubmitting}
          >
            <Save size={16} />
            {isSubmitting
              ? 'Saving…'
              : isEditing
                ? 'Save changes'
                : 'Create item'}
          </button>
        </div>
      </form>

      {confirmDiscard && (
        <ConfirmationDialog
          title="Discard unsaved changes?"
          description="Your form changes will be lost."
          confirmLabel="Discard changes"
          onConfirm={confirmCancel}
          onCancel={cancelDiscard}
        />
      )}
    </div>
  )
}
