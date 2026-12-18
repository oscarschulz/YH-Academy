import { useUiCopy as useYhuAccountLabels } from "../../app/YHUText.jsx"
import { YHUText as YHUStaticCopy } from "../../app/YHUText.jsx"
import { useUiCopy as useYhuReviewedCopy } from '../../app/YHUText.jsx'
import { YHUText } from "../../app/YHUText.jsx"
import '../../app/MemberWorkspaces.css'
import UniverseLoading from '../../app/UniverseLoading'
import ContactDeleteDialog from './ContactDeleteDialog.jsx'
import { CONTACTS_ENDPOINT, EMPTY_EXTERNAL, LEAD_SELECT_FIELDS, LEAD_FIELDS, normalizeContact, matchesSearch, CONTACT_DIVISIONS, NETWORK_INDUSTRIES, networkIndustryId } from './contactsUtils.js'
import { startTransition,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { apiFetch } from '../../services/api/apiClient'
import { createPortal } from 'react-dom'
import { useLocation } from 'react-router-dom'
import './ContactNetwork.css'

function ContactCard({
  contact,
  onEdit,
  onDelete,
}) {
  const yhuReviewedCopy = useYhuReviewedCopy()

  /* YHU_ORIGINAL_CONTACT_ACTION_MENU_PARITY */
  const [actionsOpen, setActionsOpen] = useState(false)
  const actionsRef = useRef(null)
  const actionsTriggerRef = useRef(null)

  useEffect(() => {
    if (!actionsOpen) return undefined

    const onOutside = event => {
      if (!actionsRef.current?.contains(event.target)) {
        setActionsOpen(false)
      }
    }

    const onEscape = event => {
      if (event.key === 'Escape') setActionsOpen(false)
    }

    document.addEventListener('pointerdown', onOutside)
    document.addEventListener('keydown', onEscape)

    return () => {
      document.removeEventListener('pointerdown', onOutside)
      document.removeEventListener('keydown', onEscape)
    }
  }, [actionsOpen])

  const displayName =
    contact.fullName ||
    contact.companyName ||
    contact.email ||
    contact.phone ||
    'Unnamed Contact'

  const meta = [
    contact.contactRole,

    contact.companyName &&
    contact.companyName !== displayName
      ? contact.companyName
      : '',

    [
      contact.city,
      contact.country,
    ]
      .filter(Boolean)
      .join(', '),
  ].filter(Boolean)

  const communication = [
    contact.email,
    contact.phone,
  ].filter(Boolean)

  const external =
    contact.contactType === 'external'

  return (
    <article
      className="yh-dashboard-my-contact-card"
      data-yh-my-contact-id={contact.id}
    >
      <div className="yh-dashboard-my-contact-card-head">
        <div>
          <span
            className={`yh-dashboard-my-contact-source ${
              external
                ? 'is-external'
                : 'is-internal'
            }`}
          >
            {external
              ? yhuReviewedCopy("External")
              : <YHUStaticCopy value={"Academy Mission"} />}
          </span>
          {contact.contactDivision && <span className="yhu-network-contact-tag"><YHUText value={CONTACT_DIVISIONS[contact.contactDivision]} /></span>}

          <h4>
            {displayName}
          </h4>
        </div>

        {contact.id && (
          <div
            className="yh-row-actions"
            data-yh-row-actions
            ref={actionsRef}
          >
            <button
              type="button"
              className="yh-row-actions-trigger"
              ref={actionsTriggerRef}
              data-dashboard-contact-menu-toggle={contact.id}
              aria-label={yhuReviewedCopy("Open contact actions")}
              aria-haspopup="menu"
              aria-expanded={actionsOpen}
              onClick={() => setActionsOpen(value => !value)}
            >
              ⋮
            </button>

            <div
              className="yh-row-actions-menu"
              data-dashboard-contact-menu={contact.id}
              role="menu"
              hidden={!actionsOpen}
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setActionsOpen(false)
                  onEdit(contact)
                }}
              >
                {external ? <YHUStaticCopy value={"Edit Contact"} /> : yhuReviewedCopy("Edit Lead")}
              </button>

              <button
                type="button"
                role="menuitem"
                className="is-danger"
                onClick={() => {
                  setActionsOpen(false)
                  onDelete(contact, actionsTriggerRef.current)
                }}
              >
                {external ? <YHUStaticCopy value={"Delete Contact"} /> : <YHUStaticCopy value={"Delete Lead"} />}
              </button>
            </div>
          </div>
        )}
      </div>

      {meta.length > 0 && (
        <p className="yh-dashboard-my-contact-meta">
          {meta.join(' • ')}
        </p>
      )}

      {communication.length > 0 && (
        <p className="yh-dashboard-my-contact-communication">
          {communication.join(' • ')}
        </p>
      )}

      {contact.notes && (
        <p className="yh-dashboard-my-contact-notes">
          {contact.notes}
        </p>
      )}

      {!external &&
        contact.sourceMissionTitle && (
          <div className="yh-dashboard-my-contact-mission"><YHUText value={"Source:"} />{' '}
            {contact.sourceMissionTitle}
          </div>
        )}
    </article>
  )
}

export default function MyContactsWorkspace({
  onToast,
}) {
  const yhuAccountUiCopy = useYhuAccountLabels()
  const { search: locationSearch } = useLocation()
  const contactParams = new URLSearchParams(locationSearch)
  const requestedIndustry = networkIndustryId(contactParams.get('industry'))
  const requestedAdd = Boolean(requestedIndustry && contactParams.get('add') === '1')
  const [industryFilter, setIndustryFilter] = useState(requestedIndustry)
  const [divisionFilter, setDivisionFilter] = useState('all')
  useEffect(() => { setIndustryFilter(requestedIndustry) }, [requestedIndustry])

  const yhuReviewedCopy = useYhuReviewedCopy()

  const [
    internalContacts,
    setInternalContacts,
  ] = useState([])

  const [
    externalContacts,
    setExternalContacts,
  ] = useState([])

  const [activeTab, setActiveTab] =
    useState(requestedAdd ? 'external' : requestedIndustry ? 'all' : 'internal')
  const contactTabsRef = useRef(null)
  const [deletion, setDeletion] = useState(null)

  const [search, setSearch] =
    useState('')

  const [loading, setLoading] =
    useState(false)

  const [loaded, setLoaded] =
    useState(false)

  const [
    externalFormOpen,
    setExternalFormOpen,
  ] = useState(requestedAdd)

  const [
    editingExternalId,
    setEditingExternalId,
  ] = useState('')

  const [
    externalForm,
    setExternalForm,
  ] = useState(() => ({ ...EMPTY_EXTERNAL, networkIndustry: requestedAdd ? requestedIndustry : '' }))

  const [
    externalError,
    setExternalError,
  ] = useState('')

  const [
    externalSaving,
    setExternalSaving,
  ] = useState(false)

  const [
    leadEditorOpen,
    setLeadEditorOpen,
  ] = useState(false)

  const [
    leadEditorId,
    setLeadEditorId,
  ] = useState('')

  const [
    leadDraft,
    setLeadDraft,
  ] = useState({
    currency: 'USD',
    saleEnabled: 'false',
    notes: '',
  })

  const [
    leadLoading,
    setLeadLoading,
  ] = useState(false)

  const [
    leadSaving,
    setLeadSaving,
  ] = useState(false)

  useEffect(() => {
    if (!leadEditorOpen) return undefined

    const onEscape = event => {
      if (event.key !== 'Escape' || leadSaving) return
      event.preventDefault()
      setLeadEditorOpen(false)
    }

    document.addEventListener('keydown', onEscape)
    return () => document.removeEventListener('keydown', onEscape)
  }, [leadEditorOpen, leadSaving])

  const [
    leadError,
    setLeadError,
  ] = useState('')

  /* YHU_CONTACTS_LOAD_ERROR_PATCH12 */
  const [contactsError, setContactsError] = useState('')

  const loadContacts =
    useCallback(
      async ({
        silent = false,
      } = {}) => {
        setLoading(true)

        try {
          const result =
            await apiFetch(
              CONTACTS_ENDPOINT,
              {
                method: 'GET',
              },
            )

          setInternalContacts(
            Array.isArray(
              result?.internalContacts,
            )
              ? result.internalContacts.map(
                  (item) =>
                    normalizeContact(
                      item,
                      'internal',
                    ),
                )
              : [],
          )

          setExternalContacts(
            Array.isArray(
              result?.externalContacts,
            )
              ? result.externalContacts.map(
                  (item) =>
                    normalizeContact(
                      item,
                      'external',
                    ),
                )
              : [],
          )

          setContactsError('')
          setLoaded(true)
        } catch (error) {
          setContactsError(
            error?.message || 'Failed to load contacts.'
          )
          if (!silent) {
            onToast?.(
              error?.message ||
                'Failed to load contacts.',
              'error',
            )
          }
        } finally {
          setLoading(false)
        }
      },
      [onToast],
    )

  useEffect(() => {
    startTransition(() => {
      void loadContacts({ silent: false })
    })
  }, [loadContacts])

  const activeItems =
    activeTab === 'external'
      ? externalContacts
      : activeTab === 'all' ? [...internalContacts, ...externalContacts] : internalContacts

  const visibleItems =
    useMemo(
      () =>
        activeItems.filter(
          (contact) =>
            (divisionFilter === 'all' || (contact.contactDivision || 'unassigned') === divisionFilter) &&
            (!industryFilter || contact.networkIndustry === industryFilter) &&
            matchesSearch(
              contact,
              search,
            ),
        ),
      [
        activeItems,
        search,
        divisionFilter,
        industryFilter,
      ],
    )

  const changeTab = (tab) => {
    setActiveTab(
      ['all', 'external', 'internal'].includes(tab) ? tab : 'internal',
    )

    setSearch('')
    setExternalFormOpen(false)
    setEditingExternalId('')
    setExternalForm(
      EMPTY_EXTERNAL,
    )
    setExternalError('')
    setLeadEditorOpen(false)
  }

  const openExternalForm = (
    contact = null,
  ) => {
    setActiveTab('external')
    setExternalError('')

    if (contact?.id) {
      setEditingExternalId(
        contact.id,
      )

      setExternalForm({
        fullName:
          contact.fullName || '',
        companyName:
          contact.companyName ||
          '',
        contactRole:
          contact.contactRole ||
          '',
        email:
          contact.email || '',
        phone:
          contact.phone || '',
        city:
          contact.city || '',
        country:
          contact.country || '',
        notes:
          contact.notes || '',
        contactDivision: contact.contactDivision || '',
        networkIndustry: contact.networkIndustry || '',
      })
    } else {
      setEditingExternalId(
        '',
      )

      setExternalForm({
        ...EMPTY_EXTERNAL,
        contactDivision: Object.hasOwn(CONTACT_DIVISIONS, divisionFilter) ? divisionFilter : '',
        networkIndustry: industryFilter,
      })
    }

    setExternalFormOpen(
      true,
    )
  }

  const saveExternal =
    async (event) => {
      event.preventDefault()

      const payload = {
        fullName:
          externalForm.fullName.trim(),

        companyName:
          externalForm.companyName.trim(),

        contactRole:
          externalForm.contactRole.trim(),

        email:
          externalForm.email
            .trim()
            .toLowerCase(),

        phone:
          externalForm.phone.trim(),

        city:
          externalForm.city.trim(),

        country:
          externalForm.country.trim(),

        notes:
          externalForm.notes.trim(),
        contactDivision: externalForm.contactDivision,
        networkIndustry: externalForm.networkIndustry,
      }

      if (
        !payload.fullName &&
        !payload.companyName &&
        !payload.email &&
        !payload.phone
      ) {
        setExternalError(
          'Enter a name, company, email, or phone number.',
        )

        return
      }

      setExternalSaving(true)
      setExternalError('')

      try {
        const endpoint =
          editingExternalId
            ? `${CONTACTS_ENDPOINT}/${encodeURIComponent(
                editingExternalId,
              )}`
            : CONTACTS_ENDPOINT

        const result =
          await apiFetch(
            endpoint,
            {
              method:
                editingExternalId
                  ? 'PATCH'
                  : 'POST',

              body:
                JSON.stringify(
                  payload,
                ),
            },
          )

        const saved =
          normalizeContact(
            result?.contact ||
              {},
            'external',
          )

        setExternalContacts(
          (current) =>
            editingExternalId
              ? current.map(
                  (item) =>
                    item.id ===
                    editingExternalId
                      ? saved
                      : item,
                )
              : [
                  saved,
                  ...current.filter(
                    (item) =>
                      item.id !==
                      saved.id,
                  ),
                ],
        )

        setExternalFormOpen(
          false,
        )

        setEditingExternalId(
          '',
        )

        setExternalForm(
          EMPTY_EXTERNAL,
        )

        onToast?.(
          result?.message ||
            'Contact saved.',
          'success',
        )
      } catch (error) {
        setExternalError(
          error?.message ||
            'Failed to save contact.',
        )
      } finally {
        setExternalSaving(
          false,
        )
      }
    }

  const openInternalLead =
    async (contact) => {
      if (!contact?.id || leadLoading || leadSaving) return

      setLeadEditorOpen(false)
      setLeadEditorId('')
      setLeadLoading(true)
      setLeadError('')

      try {
        const result =
          await apiFetch(
            `/api/academy/lead-missions/leads/${encodeURIComponent(
              contact.id,
            )}`,
            {
              method: 'GET',
            },
          )

        const lead =
          result?.lead

        if (!lead) {
          throw new Error(
            'Lead not found.',
          )
        }

        const source = {
          ...(lead?.data &&
          typeof lead.data ===
            'object'
            ? lead.data
            : {}),
          ...lead,
        }

        const next = {
          currency:
            source.currency ||
            'USD',

          saleEnabled:
            String(
              source.saleEnabled ??
                'false',
            ),

          notes:
            source.notes || '',
        }

        LEAD_FIELDS.forEach(
          ([key]) => {
            if (
              key ===
              'followUpDueDate'
            ) {
              next[key] =
                String(
                  source[key] ||
                    '',
                ).slice(
                  0,
                  10,
                )
            } else {
              next[key] =
                String(
                  source[key] ??
                    next[key] ??
                    '',
                )
            }
          },
        )

        setLeadDraft(next)
        setLeadEditorId(contact.id)
        setLeadEditorOpen(true)
      } catch (error) {
        onToast?.(
          error?.message ||
            'Failed to open lead editor.',
          'error',
        )
      } finally {
        setLeadLoading(
          false,
        )
      }
    }

  const saveInternalLead =
    async (event) => {
      event.preventDefault()

      if (!leadEditorId || leadLoading || leadSaving) {
        return
      }

      if (
        !String(
          leadDraft.companyName ||
            '',
        ).trim()
      ) {
        setLeadError(
          'Company name is required.',
        )

        return
      }

      const payload = {}

      LEAD_FIELDS.forEach(
        ([key]) => {
          payload[key] =
            String(
              leadDraft[key] ??
                '',
            ).trim()
        },
      )

      payload.notes =
        String(
          leadDraft.notes ||
            '',
        ).trim()

      payload.email =
        String(
          payload.email ||
            '',
        )
          .trim()
          .toLowerCase()

      setLeadSaving(true)
      setLeadError('')

      try {
        const result = await apiFetch(
          `/api/academy/lead-missions/leads/${encodeURIComponent(
            leadEditorId,
          )}`,
          {
            method: 'PATCH',
            body:
              JSON.stringify(
                payload,
              ),
          },
        )

        const updatedLead = result?.lead

        if (updatedLead) {
          setInternalContacts((current) =>
            current.map((contact) =>
              String(contact.id || '') === leadEditorId
                ? normalizeContact(
                    {
                      ...contact,
                      ...(updatedLead.data &&
                      typeof updatedLead.data === 'object'
                        ? updatedLead.data
                        : {}),
                      ...updatedLead,
                      id: leadEditorId,
                    },
                    'internal',
                  )
                : contact,
            ),
          )
        }

        setLeadEditorOpen(
          false,
        )

        await loadContacts({
          silent: true,
        })

        onToast?.(
          'Lead updated successfully.',
          'success',
        )
      } catch (error) {
        setLeadError(
          error?.message ||
            'Failed to update lead.',
        )
      } finally {
        setLeadSaving(
          false,
        )
      }
    }

  const editContact = (
    contact,
  ) => {
    if (
      contact.contactType ===
      'external'
    ) {
      openExternalForm(
        contact,
      )
      return
    }

    void openInternalLead(
      contact,
    )
  }

  function deleteContact(contact, trigger) {
    if (contact?.id) setDeletion({ contact, trigger })
  }

  async function confirmDelete(contact) {
    const external = contact.contactType === 'external'
    const endpoint = external ? CONTACTS_ENDPOINT : '/api/academy/lead-missions/leads'
    const result = await apiFetch(`${endpoint}/${encodeURIComponent(contact.id)}`, { method: 'DELETE' })
    const setContacts = external ? setExternalContacts : setInternalContacts
    setContacts(current => current.filter(item => item.id !== contact.id))
    onToast?.(result?.message || yhuReviewedCopy(external ? 'Contact deleted.' : 'Lead deleted.'), 'success')
  }

  return (
    <section
      id="yh-dashboard-my-contacts-workspace"
      className="yh-dashboard-system-workspace"
      aria-label={yhuAccountUiCopy("My Contacts workspace")}
      data-yh-dashboard-react-surface="my-contacts"
    >
      <div className="yh-dashboard-system-workspace-content">
        <div
          id="yh-dashboard-my-contacts-modal"
          className="yh-dashboard-profile-modal is-dashboard-inline-workspace"
          role="region"
          aria-modal="false"
          aria-labelledby="yh-dashboard-my-contacts-title"
        >
          <div className="yh-dashboard-profile-modal-card yh-dashboard-my-contacts-card">
            <div className="yh-dashboard-profile-modal-head">
              <div>
                <div className="yh-dashboard-profile-modal-kicker"><YHUText value={"Relationship Database"} /></div>

                <h3 id="yh-dashboard-my-contacts-title"><YHUText value={"My Contacts"} /></h3>

                <p><YHUText value={"Review contacts collected through Academy missions and contacts you added manually."} /></p>
              </div>
            </div>

            <div className="yh-dashboard-profile-modal-body yh-dashboard-my-contacts-body hide-scrollbar">
              <div
                ref={contactTabsRef}
                className="yh-dashboard-my-contacts-tabs"
                role="tablist"
                aria-label={yhuReviewedCopy("Contact type")}
              >
                <button type="button" role="tab" aria-selected={activeTab === "all"}
                  className={`yh-dashboard-my-contacts-tab${activeTab === "all" ? " is-active" : ""}`}
                  onClick={() => changeTab("all")}><YHUText value="All Contacts" /> <span>{internalContacts.length + externalContacts.length}</span></button>
                <button
                  type="button"
                  className={`yh-dashboard-my-contacts-tab ${
                    activeTab ===
                    'internal'
                      ? 'is-active'
                      : ''
                  }`}
                  role="tab"
                  aria-selected={
                    activeTab ===
                    'internal'
                  }
                  onClick={() =>
                    changeTab(
                      'internal',
                    )
                  }
                ><YHUText value={"Internal"} />{' '}
                  <span>
                    {
                      internalContacts.length
                    }
                  </span>
                </button>

                <button
                  type="button"
                  className={`yh-dashboard-my-contacts-tab ${
                    activeTab ===
                    'external'
                      ? 'is-active'
                      : ''
                  }`}
                  role="tab"
                  aria-selected={
                    activeTab ===
                    'external'
                  }
                  onClick={() =>
                    changeTab(
                      'external',
                    )
                  }
                ><YHUText value={"External"} />{' '}
                  <span>
                    {
                      externalContacts.length
                    }
                  </span>
                </button>
              </div>

              <div className="yhu-network-contact-filters">
                <label><YHUText value="Division" /> <select className="yhu-member-field" value={divisionFilter} onChange={e => setDivisionFilter(e.target.value)}>
                  <option value="all">{yhuReviewedCopy("All divisions")}</option>
                  {Object.entries(CONTACT_DIVISIONS).map(([key, label]) => <option key={key} value={key}>{yhuReviewedCopy(label)}</option>)}
                  <option value="unassigned">{yhuReviewedCopy("Not assigned")}</option>
                </select></label>
                <label><YHUText value="Industry" /> <select className="yhu-member-field" value={industryFilter} onChange={e => setIndustryFilter(e.target.value)}>
                  <option value="">{yhuReviewedCopy("All industries")}</option>
                  {NETWORK_INDUSTRIES.map(({ id, label }) => <option key={id} value={id}>{yhuReviewedCopy(label)}</option>)}
                </select></label>
              </div>
              <div className="yh-dashboard-my-contacts-toolbar">
                <input
                  type="search"
                  className="yhu-member-field"
                  placeholder={yhuReviewedCopy("Search name, company, email, phone, role, or location")}
                  autoComplete="off"
                  value={search}
                  onChange={(
                    event,
                  ) =>
                    setSearch(
                      event.target
                        .value,
                    )
                  }
                />

                {activeTab !== 'internal' && (
                  <button
                    type="button"
                    className="yhu-member-primary"
                    onClick={() =>
                      openExternalForm()
                    }
                  ><YHUText value={"Add External Contact"} /></button>
                )}
              </div>

              {externalFormOpen && (
                <form
                  className="yh-dashboard-my-contacts-form"
                  noValidate
                  onSubmit={
                    saveExternal
                  }
                >
                  <div className="yh-dashboard-my-contacts-form-head">
                    <div>
                      <strong>
                        {editingExternalId
                          ? <YHUStaticCopy value={"Edit External Contact"} />
                          : yhuReviewedCopy("Add External Contact")}
                      </strong>

                      <small><YHUText value={"Save a contact that did not come from an Academy mission."} /></small>
                    </div>
                  </div>

                  <div className="yh-dashboard-my-contacts-form-grid">
                    {[
                      ['fullName', 'Full Name', 'text'],
                      ['companyName', 'Company', 'text'],
                      ['contactRole', 'Role', 'text'],
                      ['email', 'Email', 'email'],
                      ['phone', 'Phone', 'text'],
                      ['city', 'City', 'text'],
                      ['country', 'Country', 'text'],
                    ].map(
                      ([
                        key,
                        label,
                        type,
                      ]) => (
                        <label
                          key={key}
                          className="form-group"
                        >
                          <span>
                            {label}
                          </span>

                          <input
                            className="yhu-member-field"
                            type={type}
                            value={
                              externalForm[
                                key
                              ]
                            }
                            onChange={(
                              event,
                            ) =>
                              setExternalForm(
                                (
                                  current,
                                ) => ({
                                  ...current,
                                  [key]:
                                    event
                                      .target
                                      .value,
                                }),
                              )
                            }
                          />
                        </label>
                      ),
                    )}

                    <label className="form-group"><span><YHUText value="Contact division" /></span>
                      <select className="yhu-member-field" value={externalForm.contactDivision} onChange={e => { const value = e.target.value; setExternalForm(current => ({ ...current, contactDivision: value })) }}>
                        <option value="">{yhuReviewedCopy("Not assigned")}</option>
                        {Object.entries(CONTACT_DIVISIONS).map(([key, label]) => <option key={key} value={key}>{yhuReviewedCopy(label)}</option>)}
                      </select></label>
                    <label className="form-group"><span><YHUText value="Industry" /></span>
                      <select className="yhu-member-field" value={externalForm.networkIndustry} onChange={e => { const value = e.target.value; setExternalForm(current => ({ ...current, networkIndustry: value })) }}>
                        <option value="">{yhuReviewedCopy("Not assigned")}</option>
                        {NETWORK_INDUSTRIES.map(({ id, label }) => <option key={id} value={id}>{yhuReviewedCopy(label)}</option>)}
                      </select></label>
                    <label className="form-group yh-dashboard-my-contacts-form-wide">
                      <span><YHUText value={"Notes"} /></span>

                      <textarea
                        className="yhu-member-field"
                        rows="3"
                        maxLength="1200"
                        value={
                          externalForm.notes
                        }
                        onChange={(
                          event,
                        ) =>
                          setExternalForm(
                            (
                              current,
                            ) => ({
                              ...current,
                              notes:
                                event
                                  .target
                                  .value,
                            }),
                          )
                        }
                      />
                    </label>
                  </div>

                  {externalError && (
                    <div className="yh-dashboard-settings-loading is-error">
                      {
                        externalError
                      }
                    </div>
                  )}

                  <div className="yh-dashboard-my-contacts-form-actions">
                    <button
                      type="button"
                      className="yhu-member-secondary"
                      disabled={
                        externalSaving
                      }
                      onClick={() => {
                        setExternalFormOpen(
                          false,
                        )
                        setEditingExternalId(
                          '',
                        )
                        setExternalError(
                          '',
                        )
                      }}
                    ><YHUText value={"Cancel"} /></button>

                    <button
                      type="submit"
                      className="yhu-member-primary"
                      disabled={
                        externalSaving
                      }
                    >
                      {externalSaving
                        ? editingExternalId
                          ? <YHUStaticCopy value={"Saving Changes..."} />
                          : <YHUStaticCopy value={"Saving Contact..."} />
                        : editingExternalId
                          ? yhuReviewedCopy("Save Changes")
                          : <YHUStaticCopy value={"Save Contact"} />}
                    </button>
                  </div>
                </form>
              )}

              <div className="yh-dashboard-my-contacts-summary">
                {loading &&
                !loaded
                  ? <YHUStaticCopy value={"Loading your saved contacts..."} />
                  : `${visibleItems.length} of ${activeItems.length} ${
                      activeTab ===
                      'external'
                        ? 'external contact'
                        : activeTab === 'all' ? 'saved contact' : 'Academy mission contact'
                    }${
                      activeItems.length ===
                      1
                        ? ''
                        : 's'
                    }`}
              </div>

              <div className="yh-dashboard-my-contacts-list">
                {loading &&
                !loaded ? (
                  <UniverseLoading title="Loading contacts…" variant="panel" />
                ) : contactsError && !loaded ? (
                  <div
                    className="yh-dashboard-settings-loading is-error"
                    role="alert"
                  >
                    {contactsError}
                  </div>
                ) : !visibleItems.length ? (
                  <div className="yh-dashboard-my-contacts-empty">
                    <strong>
                      {search || divisionFilter !== 'all' || industryFilter
                        ? <YHUText value="No matching contacts" />
                        : activeTab === 'all' ? <YHUText value="No contacts saved yet" /> : activeTab ===
                      'external'
                        ? <YHUStaticCopy value={"No external contacts saved yet"} />
                        : <YHUStaticCopy value={"No Academy mission contacts yet"} />}
                    </strong>

                    <span>
                      {search || divisionFilter !== "all" || industryFilter
                        ? <YHUText value="Try a different search or filter." />
                        : activeTab ===
                            'external'
                          ? <YHUStaticCopy value={"Use Add External Contact to create your first manually saved contact."} />
                          : <YHUStaticCopy value={"Contacts will appear here automatically when you save contact details inside an Academy mission lead."} />}
                    </span>
                  </div>
                ) : (
                  visibleItems.map(
                    (contact) => (
                      <ContactCard
                        key={contact.contactType + ':' + contact.id}
                        contact={
                          contact
                        }
                        onEdit={
                          editContact
                        }
                        onDelete={
                          deleteContact
                        }
                      />
                    ),
                  )
                )}
              </div>
            </div>
          </div>
        </div>

        {leadEditorOpen && createPortal(
<div
            className="academy-lead-modal"
            role="dialog"
            aria-modal="true"
            aria-label={yhuAccountUiCopy("Edit Academy lead")}
          >
            <div className="academy-lead-modal-card">
              <div className="academy-lead-modal-head academy-lead-modal-head-centered">
                <div className="academy-lead-modal-head-copy">
                  <div className="academy-lead-modal-kicker"><YHUText value={"Academy Lead"} /></div>

                  <h3 className="academy-lead-modal-title"><YHUText value={"Edit Lead"} /></h3>

                  <p className="academy-lead-modal-subtitle">
                    <YHUStaticCopy value={"Update this Academy mission lead without leaving the Dashboard."} />
                  </p>
                </div>
              </div>

              {leadLoading ? (
                <UniverseLoading title="Loading lead…" variant="panel" />
              ) : (
                <form
                  className="academy-lead-form-grid"
                  noValidate
                  onSubmit={
                    saveInternalLead
                  }
                >
                  {LEAD_FIELDS.map(
                    ([
                      key,
                      label,
                      type,
                    ]) => (
                      <div
                        key={key}
                        className="form-group"
                      >
                        <label>
                          {label}
                        </label>

                        {type ===
                        'select' ? (
                          <select
                            className="yhu-member-field"
                            value={
                              leadDraft[
                                key
                              ] ?? ''
                            }
                            onChange={(
                              event,
                            ) =>
                              setLeadDraft(
                                (
                                  current,
                                ) => ({
                                  ...current,
                                  [key]:
                                    event
                                      .target
                                      .value,
                                }),
                              )
                            }
                          >
                            {(
                              LEAD_SELECT_FIELDS[
                                key
                              ] || []
                            ).map(
                              ([
                                value,
                                text,
                              ]) => (
                                <option
                                  key={`${key}-${value}`}
                                  value={
                                    value
                                  }
                                >
                                  {text}
                                </option>
                              ),
                            )}
                          </select>
                        ) : (
                          <input
                            className="yhu-member-field"
                            type={type}
                            min={
                              type ===
                              'number'
                                ? '0'
                                : undefined
                            }
                            step={
                              type ===
                              'number'
                                ? '0.01'
                                : undefined
                            }
                            value={
                              leadDraft[
                                key
                              ] ?? ''
                            }
                            onChange={(
                              event,
                            ) =>
                              setLeadDraft(
                                (
                                  current,
                                ) => ({
                                  ...current,
                                  [key]:
                                    event
                                      .target
                                      .value,
                                }),
                              )
                            }
                          />
                        )}
                      </div>
                    ),
                  )}

                  <div className="form-group academy-lead-form-span-2">
                    <label><YHUText value={"Notes"} /></label>

                    <textarea
                      className="yhu-member-field"
                      rows="4"
                      value={
                        leadDraft.notes ||
                        ''
                      }
                      onChange={(
                        event,
                      ) =>
                        setLeadDraft(
                          (
                            current,
                          ) => ({
                            ...current,
                            notes:
                              event
                                .target
                                .value,
                          }),
                        )
                      }
                    />
                  </div>

                  {leadError && (
                    <div className="academy-lead-form-span-2 yh-dashboard-settings-loading is-error">
                      {
                        leadError
                      }
                    </div>
                  )}

                  <div className="academy-lead-form-actions academy-lead-form-span-2">
                    <button
                      type="button"
                      className="yhu-member-secondary"
                      disabled={
                        leadSaving
                      }
                      onClick={() =>
                        setLeadEditorOpen(
                          false,
                        )
                      }
                    ><YHUText value={"Cancel"} /></button>

                    <button
                      type="submit"
                      className="yhu-member-primary"
                      disabled={
                        leadSaving
                      }
                    >
                      {leadSaving
                        ? yhuReviewedCopy("Saving...")
                        : yhuReviewedCopy("Save Changes")}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>,
        document.body
      )}
      </div>
      {deletion && (
        <ContactDeleteDialog
          contact={deletion.contact}
          trigger={deletion.trigger}
          fallbackFocus={contactTabsRef}
          onDismiss={() => setDeletion(null)}
          onConfirm={confirmDelete}
        />
      )}
    </section>
  )
}
