import { YHUText as YHUStaticCopy } from "./YHUText.jsx"
import UniverseLoading from './UniverseLoading'
import { legacyDashboardMessagesTarget } from './academyMessagesPath.js'
import { legacyDashboardAcademyTarget } from './academyWorkspacePath.js'
import { walletPath } from './memberNavigation.js'
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { Component, lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { apiFetch, getStoredAuthToken, clearClientAuthState } from '../services/api/apiClient'
import YhuToast from './YhuToast.jsx'
import '../features/dashboard/DashboardHeader.css'
const BillingQaSettingsWorkspace=lazy(()=>import('../features/settings/SettingsWorkspace'))

function BillingQaSettingsPage(){
  const navigate=useNavigate()
  const [toast,setToast]=useState(null)
  const toastSequence=useRef(0)
  const onToast=useCallback((message,type='info')=>{
    const cleanMessage=String(message || '').trim()
    if(cleanMessage) setToast({message:cleanMessage,type,id:++toastSequence.current})
  },[])
  useEffect(()=>{
    if(!toast)return undefined
    const timeoutId=window.setTimeout(()=>setToast(current=>current===toast?null:current),3200)
    return ()=>window.clearTimeout(timeoutId)
  },[toast])
  if(!getStoredAuthToken())return <Navigate to="/login" replace />
  async function logout(){
    try{await apiFetch('/api/logout',{method:'POST',body:'{}'})}catch{}
    clearClientAuthState()
    navigate('/login',{replace:true})
  }
  return <main className="yhu-billing-qa-shell" style={{minHeight:'100dvh',width:'100%',padding:'max(12px, env(safe-area-inset-top)) 12px 24px',boxSizing:'border-box'}}>
    <header style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:12,marginBottom:16}}>
      <div><strong>YH Universe · Billing QA</strong><p style={{margin:'4px 0',fontSize:13}}>Google Play sandbox testing only. No live badge access.</p></div>
      <button type="button" className="btn-secondary" onClick={logout}>Sign out</button>
    </header>
    <Suspense fallback={<UniverseLoading title="Loading payment plans" />}>
      <BillingQaSettingsWorkspace billingQaOnly onToast={onToast} onLogout={logout}/>
    </Suspense>
    <YhuToast key={toast?.id ?? 0} toast={toast} autoDismiss/>
  </main>
}

const AiNurturePage = lazy(() =>
  import('../features/ai-nurture/AiNurturePage')
)

const CollectionsPage = lazy(() =>
  import('../features/collections/CollectionsWorkspace')
    .then(module => ({ default: module.CollectionsPage }))
);

const CollectionsLoginPage = lazy(() =>
  import('../features/collections/CollectionsWorkspace')
    .then(module => ({ default: module.CollectionsLoginPage }))
);

const AcademyEmbedPage = lazy(() =>
  import('../features/academy/AcademyEmbedPage')
);

const AdminLoginPage = lazy(() => import('../features/admin/AdminLoginPage'))
const AdminOverviewPage = lazy(() => import('../features/admin/AdminOverviewPage'))
const WorkspaceRoute = lazy(() => import('./WorkspaceRoute'))
import LandingAuthPage from '../features/landing/LandingAuthPage'


import LegalPages from '../features/legal/LegalPages'

function FederationLegacyCheckoutRedirect() {
  const location = useLocation()
  return (
    <Navigate
      to={{
        pathname: '/federation',
        search: location.search,
        hash: location.hash,
      }}
      replace
    />
  )
}

function LegacyWalletRedirect() {
  const { search, hash } = useLocation()
  return <Navigate to={walletPath(search, hash)} replace />
}

function DashboardOrAcademyMessagesRoute() {
  const { pathname, search, hash } = useLocation()
  const target = legacyDashboardMessagesTarget(pathname, search) ||
    legacyDashboardAcademyTarget(pathname, search, hash)
  return target ? <Navigate to={target} replace /> : <WorkspaceRoute workspaceId="dashboard" />
}

class PlazaRouteBoundary extends Component {
  state = { failed: false, pathname: this.props.pathname }

  static getDerivedStateFromProps({ pathname }, state) {
    return pathname === state.pathname ? null : { failed: false, pathname }
  }

  static getDerivedStateFromError() { return { failed: true } }

  render() {
    if (!this.state.failed) return this.props.children
    return <UniverseLoading title="Unable to load Plaza" error
      description="Try reloading Plaza, or return to the Dashboard."
      action={<div className="yhu-loading-recovery-actions">
        <button className="yhu-member-primary" type="button" onClick={() => window.location.reload()}>Reload Plaza</button>
        <Link className="yhu-member-secondary" to="/dashboard">Back to Dashboard</Link>
      </div>} />
  }
}

export default function AppRouter() {
  const { pathname } = useLocation()
  // This flag is set only in the internal billing-QA candidate and QA Preview.
  // The exact existing SettingsWorkspace and RevenueCat purchase flow are used.
  if(import.meta.env.VITE_YHU_BILLING_QA === 'true') return <Routes>
    <Route path="/" element={<Navigate to={getStoredAuthToken()?'/settings':'/login'} replace/>}/>
    <Route path="/login" element={<LandingAuthPage key="billing-qa-signin" initialMode="login"/>}/>
    <Route path="/settings" element={<BillingQaSettingsPage/>}/>
    <Route path="*" element={<Navigate to="/settings" replace/>}/>
  </Routes>
  const isPlaza = /^\/plaza(?:\/|$)/i.test(pathname)
  const isAcademy = /^\/academy(?:\/|$|-embed(?:\.html)?$)/i.test(pathname)
  const plazaRoute = <PlazaRouteBoundary pathname={pathname}><WorkspaceRoute workspaceId="plaza" /></PlazaRouteBoundary>
  return (
    <Suspense
      fallback={isAcademy
        ? <UniverseLoading title="Loading Academy" variant="line" />
        : <UniverseLoading title={isPlaza ? 'Loading Plaza' : undefined} />}
    >
    <Routes>
      <Route
        path="/"
        element={<LandingAuthPage key="home" />}
      />

      <Route
        path="/login"
        element={
          <LandingAuthPage key="signin" initialMode="login" />
        }
      />

      <Route
        path="/register"
        element={
          <LandingAuthPage key="join" initialMode="register" />
        }
      />

      <Route
        path="/forgot-password"
        element={
          <LandingAuthPage initialMode="forgot" />
        }
      />

      <Route
        path="/dashboard"
        element={<DashboardOrAcademyMessagesRoute />}
      />

      <Route
        path="/academy"
        element={<WorkspaceRoute workspaceId="academy" />}
      />
      <Route
        path="/academy/:sectionId"
        element={<WorkspaceRoute workspaceId="academy" />}
      />

      <Route
        path="/plaza"
        element={plazaRoute}
      />
      <Route
        path="/plaza/:sectionId"
        element={plazaRoute}
      />

      <Route
        path="/federation"
        element={<WorkspaceRoute workspaceId="federation" />}
      />
      <Route
        path="/federation/:sectionId"
        element={<WorkspaceRoute workspaceId="federation" />}
      />
      <Route
        path="/federation.html"
        element={<FederationLegacyCheckoutRedirect />}
      />

      <Route
        path="/messages"
        element={<DashboardOrAcademyMessagesRoute />}
      />

      <Route
        path="/business-chats"
        element={<WorkspaceRoute workspaceId="business-chats" />}
      />

      <Route
        path="/profile"
        element={<WorkspaceRoute workspaceId="profile" />}
      />

      <Route
        path="/wallet"
        element={<LegacyWalletRedirect />}
      />

      <Route
        path="/settings"
        element={<WorkspaceRoute workspaceId="settings" />}
      />

      <Route path="/privacy" element={<LegalPages page="privacy" />} />
      <Route path="/terms" element={<LegalPages page="terms" />} />
      <Route path="/child-safety" element={<LegalPages page="child-safety" />} />
      <Route path="/delete-account" element={<LegalPages page="delete-account" />} />
      {/* YHU_LEGAL_HTML_ROUTE_ALIASES_V1 */}
      <Route path="/privacy.html" element={<Navigate to="/privacy" replace />} />
      <Route path="/terms.html" element={<Navigate to="/terms" replace />} />
      <Route path="/child-safety.html" element={<Navigate to="/child-safety" replace />} />
      <Route path="/delete-account.html" element={<Navigate to="/delete-account" replace />} />
      <Route path="/collections/:loginAccessKey" element={
        <Suspense fallback={<div role="status" style={{ padding: 24 }}><YHUStaticCopy value={"Loading Collections..."} /></div>}>
          <CollectionsPage />
        </Suspense>
      } />
      <Route path="/collections-login/:loginAccessKey" element={
        <Suspense fallback={<div role="status" style={{ padding: 24 }}><YHUStaticCopy value={"Loading Collections Login..."} /></div>}>
          <CollectionsLoginPage />
        </Suspense>
      } />

      <Route
        path="/internal/ai-nurture.html"
        element={<Suspense fallback={null}><AiNurturePage /></Suspense>}
      />
      <Route
        path="/internal/ai-nurture"
        element={<Suspense fallback={null}><AiNurturePage /></Suspense>}
      />
      <Route path="/academy-embed" element={
        <Suspense fallback={<UniverseLoading title="Loading Academy" variant="line" />}>
          <AcademyEmbedPage />
        </Suspense>
      } />

      <Route
        path="/academy-embed.html"
        element={
          <Suspense fallback={<UniverseLoading title="Loading Academy" variant="line" />}>
            <AcademyEmbedPage />
          </Suspense>
        }
      />
      <Route path="/admin/:adminRouteKey/login" element={<AdminLoginPage />} />
      <Route path="/admin/:adminRouteKey/panel" element={<AdminOverviewPage />} />
<Route path="/admin/:adminRouteKey/panel-preview" element={<AdminOverviewPage />} />
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
    </Suspense>
  )
}
