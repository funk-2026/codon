import { useQuery } from '@tanstack/react-query';
import { listPlans } from '@/src/api/subscriptions';
import { keys } from './keys';
import { useMe } from './profile';

export type Plan = {
  id: string;
  name: string;
  courseId: string;
  /** The free plan of the course (CR-004 section 27). */
  isTrial: boolean;
  /** The student's own subscription end date for this plan, while it is active. */
  endsOn?: string;
  price: number;
  durationMonths: number;
  durationLabel: string;
  benefits: string[];
  /** The plan the student is subscribed to right now. */
  current?: boolean;
};

const durationLabel = (days: number) =>
  days % 365 === 0 ? `${days / 365} year${days === 365 ? '' : 's'}` : days >= 28 ? `${Math.round(days / 30)} month${Math.round(days / 30) === 1 ? '' : 's'}` : `${days} day${days === 1 ? '' : 's'}`;

/** Subscription plans of one course (all courses when none is given): the free plan first, then Plan A, B, C. */
export function usePlans(courseId?: string | null) {
  const me = useMe();
  const plans = useQuery({ queryKey: keys.plans, queryFn: listPlans, staleTime: 10 * 60_000 });
  const subs = me.data?.active_subscriptions ?? (me.data?.active_subscription ? [me.data.active_subscription] : []);
  const data: Plan[] | undefined = plans.data?.plans
    .filter((p) => !courseId || p.course_id === courseId)
    .sort((a, b) => Number(!!b.is_trial) - Number(!!a.is_trial) || (a.order_index ?? 0) - (b.order_index ?? 0) || a.price_paise - b.price_paise)
    .map((p) => {
      const mine = subs.find((x) => x.plan_id === p.id);
      return {
        id: p.id,
        name: p.name,
        courseId: p.course_id,
        isTrial: !!p.is_trial,
        endsOn: mine?.end_date,
        price: p.price_paise / 100,
        durationMonths: Math.max(1, Math.round(p.duration_days / 30)),
        durationLabel: durationLabel(p.duration_days),
        benefits: p.benefits || [],
        current: !!mine,
      };
    });
  return {
    plans: data,
    kycRequired: me.data?.kyc_required ?? false,
    isPending: plans.isPending || me.isPending,
    isError: plans.isError || me.isError,
    refetch: () => void Promise.all([plans.refetch(), me.refetch()]),
  };
}

/** The raw plan list (checkout picks one by id). */
export const usePlanList = () => useQuery({ queryKey: keys.plans, queryFn: listPlans, staleTime: 10 * 60_000 });
