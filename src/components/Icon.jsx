import { DynamicIcon } from "lucide-react/dynamic";

/**
 * Renders a Lucide icon from a kebab-case name string (e.g. "brain-circuit"),
 * matching the original data-lucide="..." attributes 1:1 so the mock data's
 * `icon` fields work unchanged. Sizing/color is controlled entirely by the
 * existing component CSS (plain `svg` descendant selectors), same as before.
 */
export default function Icon({ name, ...props }) {
  return <DynamicIcon name={name} {...props} />;
}
