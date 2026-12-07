import { Link } from 'react-router'
import { useT } from '../lib/i18n'
import { Empty } from '../ui/misc'

export function NotFound() {
  const { t } = useT()
  return <div className="card"><Empty title={t('misc.notFound')} action={<Link className="btn btn-dark" to="/">{t('misc.toHome')}</Link>} /></div>
}
