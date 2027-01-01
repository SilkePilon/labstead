import { motion } from 'motion/react';
import { type Ref, useState } from 'react';
import { Area, between } from '../dither/charts';
import { DAY, HOUR, useFormat } from '../format';
import type { Typical } from './requests';

export function Quiet({
  typical,
  plan,
  sure,
  ref,
}: {
  typical: Typical;
  plan?: number;
  sure: boolean;
  ref?: Ref<HTMLElement>;
}) {
  const format = useFormat();
  const [hover, setHover] = useState<number | null>(null);
  const { from, values, peak, quiet } = typical;
  const mark = plan !== undefined && plan >= from && plan <= from + DAY ? (plan - from) / DAY : undefined;
  const at = hover === null ? 0 : from + Math.round((hover * DAY) / (HOUR / 6)) * (HOUR / 6);
  return (
    <motion.section
      ref={ref}
      className="up-quiet-time"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
    >
      <h4>
        Typical requests per hour
        <span className="tab">
          {hover === null
            ? `Lowest at ${format.clock(quiet)}`
            : `${format.clock(at)}, ${format.count(Math.round(between(values, hover)))} / h`}
        </span>
      </h4>
      <div className="up-chart">
        <Area
          values={values}
          top={peak * 1.3}
          mark={mark}
          hover={hover}
          onHover={setHover}
          fade={false}
          className="up-area"
        />
        {mark !== undefined && (
          <span
            className="up-flag"
            data-on={sure || undefined}
            style={
              mark > 0.75 ? { right: `calc(${(1 - mark) * 100}% + 10px)` } : { left: `calc(${mark * 100}% + 10px)` }
            }
          >
            {sure ? `Installs at ${format.clock(plan!)}` : format.clock(plan!)}
          </span>
        )}
      </div>
    </motion.section>
  );
}
