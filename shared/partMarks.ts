/** Two marks the owner sets on an order by hand: the part is bought from the supplier, the part has arrived. Both can stand together, as the tags in Workiz. */
export type PartMark = { ordered: boolean; got: boolean }
export type PartMarkName = keyof PartMark
export type PartMarks = Record<string, PartMark>
