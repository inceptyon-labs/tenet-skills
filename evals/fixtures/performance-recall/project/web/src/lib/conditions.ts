import _ from "lodash";

export const label = (condition: string) => _.startCase(condition);
export const countBy = <T,>(items: T[], key: (item: T) => string) => _.countBy(items, key);
