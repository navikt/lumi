import {
  CompassIcon,
  NumberListIcon,
  PuzzlePieceIcon,
  StarIcon,
  TasklistIcon,
} from "@navikt/aksel-icons";
import { Tag, type TagProps } from "@navikt/ds-react";
import { type ComponentType, forwardRef, type SVGProps } from "react";
import {
  type SurveyTypeId,
  surveyTypeId,
  surveyTypes,
} from "~/utils/surveyType";

type SurveyTypeColor = NonNullable<TagProps["data-color"]>;

/*
 * The icon and colour a survey type has wherever it is named: where a team
 * chooses it, in the editor and in the dashboard. The colours are the ones
 * Aksel leaves without a meaning of their own, so no type reads as a status.
 */
const marks: Record<
  SurveyTypeId,
  { Icon: ComponentType<SVGProps<SVGSVGElement>>; color: SurveyTypeColor }
> = {
  rating: { Icon: StarIcon, color: "meta-lime" },
  discovery: { Icon: CompassIcon, color: "brand-beige" },
  topTasks: { Icon: TasklistIcon, color: "brand-blue" },
  taskPriority: { Icon: NumberListIcon, color: "meta-purple" },
  custom: { Icon: PuzzlePieceIcon, color: "neutral" },
};

export function surveyTypeColor(type: SurveyTypeId | undefined) {
  return marks[surveyTypeId(type)].color;
}

/** The type's icon alone. Decorative: name the type in text beside it. */
export function SurveyTypeIcon({ type }: { type: SurveyTypeId | undefined }) {
  const { Icon } = marks[surveyTypeId(type)];
  return <Icon aria-hidden />;
}

interface SurveyTypeTagProps
  extends Omit<TagProps, "children" | "variant" | "icon" | "data-color"> {
  type: SurveyTypeId | undefined;
}

/** The type's name with its icon and colour. */
export const SurveyTypeTag = forwardRef<HTMLSpanElement, SurveyTypeTagProps>(
  function SurveyTypeTag({ type, size = "small", ...rest }, ref) {
    const id = surveyTypeId(type);
    return (
      <Tag
        {...rest}
        ref={ref}
        variant="moderate"
        size={size}
        data-color={marks[id].color}
        icon={<SurveyTypeIcon type={id} />}
      >
        {surveyTypes[id].name}
      </Tag>
    );
  },
);
