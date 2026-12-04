# jq --arg tabs <tab bar mod> -f add-fizzy.jq layouts/<name>.json
# Adds the Fizzy page to the right panel's `panel-body` stack, bare when the stack's pages are, and points blocks showing
# Herdr's own tab bar (`tabs`, or `sheet-tabs` since Herdr 0.1.19) at $tabs (pass either of those to leave the tab bar
# alone). Node ids are unique in a layout, so a `fizzy` id anywhere else stops it.
def herdr_bars: ["tabs", "sheet-tabs"];
def herdr_bar: . as $mod | herdr_bars | index($mod) != null;
def bare_pages: any(.children[]?; .content.props.bare? == true);
def page(bare): { id: "fizzy", type: "block", content: ({ mod: "fizzy" } + (if bare then { props: { bare: true } } else {} end)) };
def stacks: .. | objects | select(.id == "panel-body" and .type == "stack");

if ([stacks] | length) != 1 then error("no single panel-body stack in this layout")
elif ([.. | objects | select(.id == "fizzy")] | length) > ([stacks | .children[]? | select(.id == "fizzy")] | length)
  then error("another node already has the id fizzy")
else
  (stacks |= (if any(.children[]?; .id == "fizzy") then . else .children += [page(bare_pages)] end))
  | if ($tabs | herdr_bar) then .
    else (.. | objects | select(.content.mod? | herdr_bar) | .content.mod) |= $tabs end
end
