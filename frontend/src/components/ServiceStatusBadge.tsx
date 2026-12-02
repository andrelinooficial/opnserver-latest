import { Badge } from '@fluentui/react-components';
import type { ServiceHealthState } from '../services/apiClient';

interface ServiceStatusBadgeProps {
  status: ServiceHealthState;
}

const STATUS_COLOR_MAP: Record<
  ServiceHealthState,
  'success' | 'warning' | 'danger' | 'informative' | 'subtle'
> = {
  Ativo: 'success',
  Inativo: 'subtle',
  Parado: 'warning',
  Falha: 'danger',
  'Não configurado': 'informative',
};

export function ServiceStatusBadge({ status }: ServiceStatusBadgeProps) {
  return (
    <Badge appearance="filled" color={STATUS_COLOR_MAP[status]}>
      {status}
    </Badge>
  );
}
