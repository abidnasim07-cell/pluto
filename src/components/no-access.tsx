import { PageNote } from "@/components/bc/page";
import { RIGHTS, type Feature, type Right } from "@/lib/rights";

/** Shown instead of a page the admin may not use: the feature is off, or the right was taken away. */
export function NoAccess({
  right,
  featureOn,
}: {
  right: Right;
  featureOn: (f: Feature) => boolean;
}) {
  const r = RIGHTS.find((x) => x.key === right);
  const off = r?.feature && !featureOn(r.feature);
  return (
    <PageNote>
      {off
        ? `${r.label} is turned off for this organisation. The super admin can turn it on in Organisation → Developer.`
        : `You don't have the "${r?.label ?? right}" right. Ask the super admin to give it to you in Admins.`}
    </PageNote>
  );
}
