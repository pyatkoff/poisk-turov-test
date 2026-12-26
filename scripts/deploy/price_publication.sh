set -euo pipefail
[[ "$GITHUB_REPOSITORY" = pyatkoff/poisk-turov-test && "$GITHUB_REF" = refs/heads/main &&
   "$GITHUB_ACTOR" = pyatkoff && "$GITHUB_RUN_ATTEMPT" = 1 && "$RECEIPT_SHA256" =~ ^[0-9a-f]{64}$ ]]
repo=pyatkoff/poisk-turov-test
app=pyatkoff/max-search-bot
test "$(gh api "repos/$repo/git/ref/heads/main" --jq .object.sha)" = "$GITHUB_SHA"
bundle_sha=693d11adf38bbdeeac471455ab80fd41e6ea4fc30b60ccd47961e319bb0fdf34
previous_bundle_sha=7f5704d1598755a962438b26d8a03f475673770177e520290ec60f9d127553b2
handoff="$(gh api "repos/$app/issues/comments/7336465222")"
standing="${PRICE_STANDING_SHA256:-}"
[[ "$GITHUB_SHA" =~ ^[0-9a-f]{40}$ ]]
verify_feed_permit() {
  gh api "repos/$app/issues/comments/7029866773" | jq -e '(.body | fromjson | .state) == "FEED55_PERMIT_NONE"' >/dev/null
}
verify_standing() {
  local policy until
  policy="$(jq -er '
    select(.user.login == "pyatkoff" and .user.id == 226193297) | .body | split("\n")
    | map(select(startswith("PRICE_NATIVE_POLICY "))) | last // empty' <<< "$1")" || return 1
  [[ "$(printf '%s' "$policy" | sha256sum | cut -d' ' -f1)" = "$standing" ]] || return 1
  until="$(jq -er 'select(type == "object" and keys == ["expires_at","scope","state"]
    and .state == "active" and .scope == "price-1000-and-baseline-85") | .expires_at | fromdateiso8601' \
    <<< "${policy#PRICE_NATIVE_POLICY }")" || return 1
  (( until > $(date -u +%s) )) || return 1
  printf '%s\n' "$until"
}
if [[ -n "$standing" ]]; then
  [[ "$GITHUB_EVENT_NAME" = workflow_run && "$standing" =~ ^[0-9a-f]{64}$ &&
      "${PRICE_STANDING_CUTOFF:-}" =~ ^[1-9][0-9]{9}$ ]]
  authority_revision="$standing"
  expiry="$(verify_standing "$handoff")"
  if (( PRICE_STANDING_CUTOFF < expiry )); then expiry="$PRICE_STANDING_CUTOFF"; fi
  max_window=600
else
  authority_revision="$(jq -er .updated_at <<< "$handoff")"
  [[ "$authority_revision" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$ ]]
  content_updated="$(gh api "repos/$app/issues/1566" --jq .updated_at)"
  # Keep approved one-shot windows usable while the installed publisher is switched.
  legacy="$(jq -er --arg event "$GITHUB_EVENT_NAME" --arg receipt "$RECEIPT_SHA256" --arg updated "$content_updated" --arg workflow "$GITHUB_SHA" \
      --arg bundle "$bundle_sha" --arg previous "$previous_bundle_sha" '
    select(.user.login == "pyatkoff") | .body | split("\n")
    | map(select(startswith("PRICE_NATIVE_WINDOW ")) | ltrimstr("PRICE_NATIVE_WINDOW ") | fromjson)
    | last
    | select($event != "schedule" or (has("observer_run_id") | not))
    | select(.purpose == "native-top500-price" and .receipt_sha256 == $receipt and .content_issue_updated_at == $updated
        and .workflow_sha == $workflow and (.bundle_sha256 == $bundle or .bundle_sha256 == $previous)
        and (.app_sha | test("^[0-9a-f]{40}$")))
    | [.expires_at, .bundle_sha256] | @tsv' <<< "$handoff")"
  read -r window bundle_sha <<< "$legacy"
  [[ "$window" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$ ]]
  expiry="$(date -u -d "$window" +%s)"
  max_window=600
fi
verify_feed_permit
now="$(date -u +%s)"
(( expiry > now && expiry <= now + max_window ))
# Reuse only successful commit/path proofs during this publisher invocation.
verify_app_blob() {
  local path="$1" sha="$2" expected="$3" actual
  local key="$sha:$path"
  [[ "${verified_blobs[$key]:-}" != "$expected" ]] || return 0
  actual="$(gh api "repos/$app/contents/$path?ref=$sha" --jq .sha)" || return 1
  # Reviewed Manager3 trigger-only changes. The visual QA jobs and permissions are identical.
  if [[ "$path" == .github/workflows/workspace-v2-visual-qa.yml &&
        "$expected" == 750a0f43bfbb6b82c4da4655b9664f20b8ead996 &&
        ( "$actual" == ba1ca3fedc6db52bc290fd203d9c03bf1c200942 ||
          "$actual" == 75b9d845e24effc3c94c3a79a3987570392955cc ||
          "$actual" == 5d1ab5b5f2d013c7c548b2f3ba9230304411a793 ) ]]; then
    verified_blobs[$key]="$expected"
    return 0
  fi
  # #2111 adds Manager3 server history checks under the same installation lock.
  if [[ "$path" == tools/deploy_locked_migrations.sh &&
        "$expected" == 437df7029636e658b914797241d77e722d56bc38 &&
        "$actual" == 30566d682e233e84e0dd6e754d35695a04add6f9 ]]; then
    verified_blobs[$key]="$expected"
    return 0
  fi
  [[ "$actual" == "$expected" ]] || return 1
  verified_blobs[$key]="$actual"
}
# APP #2201 has a reviewed toolchain and the same deploy lock. Only
# interface-only successors may share this anchor. Keep the old proofs
# independent for runs still finishing on earlier revisions.
ui_base=78ece7f7c0b74d267d08aa7c925a1ed29e53a83b
# #2207 leaves the 27 publisher files and 8 deploy/lock files unchanged.
# Its signed merge tree also pins the extra Manager command in tools. Never
# trust a commit ID as a tree ID. Only a direct UI change may share this base.
app2207=aca89d0c3111769674166a1b0a3ed91caa80c5b4
app2207_tree=7d8d9d9e71d7d7ee395fc24a099569d46ab44ee9
verify_2207_tree() {
  local ref="$1" tree
  [[ -z "${reviewed_2207[$ref]:-}" ]] || return 0
  tree="$(gh api "repos/$app/git/commits/$ref" | jq -er --arg ref "$ref" --arg base "$app2207" \
    --arg parent "$ui_base" --arg tree "$app2207_tree" '
    select(.sha==$ref and (.parents|type=="array")
      and (.tree.sha|type=="string" and length==40 and test("^[0-9a-f]{40}$")))
    | select(if $ref==$base then .verification.verified==true and .tree.sha==$tree and
          [.parents[].sha]==[$parent,"0cdca97e71892d292fc828ac6a37f48eb833b843"]
        else [.parents[].sha]==[$base] end)
    | .tree.sha')" || return 1
  if [[ "$ref" != "$app2207" ]]; then
    verify_2207_tree "$app2207" || return 1
    [[ "$tree" == "$app2207_tree" ]] || same_app_runtime_tree "$app2207_tree" "$tree" || return 1
  fi
  reviewed_2207[$ref]=1
}
# Compare both sides as complete ordinary blob lists. Only these nine
# Manager implementation bodies may vary. Every other name, object, mode
# and type (including the entire PRICE runtime) remains fixed.
manager_php_inventory() {
  gh api "repos/$app/git/trees/$2" | jq -sce --arg area "$1" --arg tree "$2" '
    (if $area=="ai" then ["ManagerDraftClient.php"]
     else ["GhostEventsQualityReader.php","ManagerAiDraftService.php",
       "ManagerAiDraftReferenceContext.php","ManagerGhostTriggerLatency.php","ManagerGhostReviewService.php","MonthlyReplyQualityReadService.php",
       "ManagerPreparedReplyService.php","ManagerRequestHotelFocus.php",
       "ManagerRequestProfile.php","TourConsultationPolicy.php"] end) as $allowed
    | select(length==1) | .[0] | select(.sha==$tree and .truncated==false and (.tree|type=="array"))
    | .tree | select(length==(map(.path)|unique|length))
    | select(all(.[]; .type=="blob" and .mode=="100644"
        and (.path|type=="string" and length>0 and (contains("/")|not))
        and (.sha|type=="string" and length==40 and test("^[0-9a-f]{40}$"))))
    | select(($allowed-map(.path))==[])
    # #2230: only the reviewed pair of regular Ghost presentation files
    # has the same PRICE contract as the preceding reader.
    | if $area=="services" and any(.[]; .path=="ManagerGhostReviewDisplay.php") then
        select(any(.[]; .path=="ManagerGhostReviewDisplay.php" and .sha=="3f861d06bfe522bcf18f02a1885a46e3273364c8"))
        | select(any(.[]; .path=="ManagerGhostReviewSource.php" and .sha=="46cd8d1285cfb92efa3423dc63869d43cbb047aa"))
        | map(select(.path!="ManagerGhostReviewDisplay.php"))
        | map(if .path=="ManagerGhostReviewSource.php" then .sha="018155467456cad416601f4004c8e75aed73a442" else . end)
      else . end
    | map([.path,(if (.path as $name | $allowed | index($name))!=null then null else .sha end)]) | sort'
}
ui_root_inventory() {
  gh api "repos/$app/git/trees/$1" | jq -sce --arg tree "$1" '
    select(length==1) | .[0] | select(.sha==$tree and .truncated==false and (.tree|type=="array"))
    | .tree | select(length==(map(.path)|unique|length))
    | select(all(.[]; (.sha|type=="string" and length==40 and test("^[0-9a-f]{40}$"))))
    | map([.path,.type,.mode,(if .type=="tree" and .mode=="040000"
          and (.path|IN("docs","tests","assets","manager","manager2","manager3","website"))
          then null else .sha end)]) | sort'
}
verify_manager_scope() {
  local baseline changes area before after prior current
  baseline="$(ui_root_inventory "$3")" || return 1
  [[ "$(printf '%s\n' "$baseline" | sha256sum | cut -d' ' -f1)" == "$2" ]] || return 1
  changes="$(jq -enr --argjson old "$baseline" --argjson new "$1" '
    def scoped: (.[0]|IN("ai","services")) and .[1]=="tree" and .[2]=="040000";
    def fixed: map(if scoped then .[3]=null else . end);
    select(($old|fixed)==($new|fixed))
    | [($old[]|select(scoped)) as $a | $new[]
       | select(.[0]==$a[0] and .[3]!=$a[3]) | [.[0],$a[3],.[3]]]
    | select(length>0) | .[] | @tsv')" || return 1
  while IFS=$'\t' read -r area before after; do
    prior="$(manager_php_inventory "$area" "$before")" || return 1
    current="$(manager_php_inventory "$area" "$after")" || return 1
    [[ -n "$prior" && "$prior" == "$current" ]] || return 1
  done <<< "$changes"
}
# A signed main merge may change the seven existing interface directories
# plus the narrow Manager PHP scope above.
# Bind every other root object (including .github, tools, services, config,
# migrations and JS resolution paths) by name, type, mode and Git object.
# #2216, #2221 and #2225 have distinct reviewed roots and QA tools.
# No mutable run, step, clock or permission is cached.
verify_ui_contract() {
  local ref="$1" tree proof
  [[ "$ref" =~ ^[0-9a-f]{40}$ ]] || return 1
  [[ -z "${verified_ui[$ref]:-}" ]] || return 0
  tree="$(gh api "repos/$app/git/commits/$ref" | jq -ser --arg ref "$ref" '
    def oid: type=="string" and length==40 and test("^[0-9a-f]{40}$");
    select(length==1) | .[0] | select(.sha==$ref and .verification.verified==true
      and (.parents|type=="array" and length==2 and all(.[]; .sha|oid))
      and (.parents[0].sha!=.parents[1].sha) and (.tree.sha|oid))
    | .tree.sha')" || return 1
  local expected=db2e8764f1490962c52b2dd6bbbefeaebb41d0d44f5436c793f9d4a8aa8e1fdd
  local anchor=982e88f79fa5321532b62ee4c8ba34fba191504c tools
  proof="$(ui_root_inventory "$tree")" || return 1
  # The tree of tools selects one entire reviewed root. #2221 includes
  # the inactive reader only. Activating feed/.htaccess changes this proof.
  tools="$(jq -er '[.[] | select(.[0]=="tools" and .[1]=="tree" and .[2]=="040000") | .[3]]
    | select(length==1) | .[0]' <<< "$proof")" || return 1
  case "$tools" in
    081a62250eb3f4817a9d5bd54ab92c7540275645) ;;
    877fee183dc5af909d0215076d9f9ce477684afa)
      anchor=bb763e9460f1cb6feb5d292fc122e107929b97f7
      expected=4632a471d39274467d432310c5b5c4b3576165192076afef57ff0c693f197796 ;;
    e4a56d0eaa79a5374dfd06a7b62c81596f051d39)
      anchor=1cb6877a3ee9cc57fab7c1416989c0265e19c9cb
      expected=0d399a12a9834aac2c308a24845db0adfa0a2965c94ca7b9b51d9156d55e8309 ;;
    *) return 1 ;;
  esac
  [[ "$(printf '%s\n' "$proof" | sha256sum | cut -d' ' -f1)" == "$expected" ]] ||
    verify_manager_scope "$proof" "$expected" "$anchor" || return 1
  verified_ui[$ref]="$tools"
}
verify_app_observer_tree() {
  local sha="$1" reference=4f02e22da0dc7528a08e77fd1c7c24baa098ec66
  if [[ "$sha" == "$app2207" ]]; then verify_2207_tree "$sha" || return 1; return 0; fi
  case "$sha" in
    # Compare UI-only successors to APP #2168. Prior reviewed
    # revisions remain exact matches after the observer blob check.
    "$reference"|3fe22f63a9df461b62fffd77d3175a361ac9a338|116957270e363507bd886cc73d6237c8302f07a7|d22a1902fcf3f9e7b86b7f43afa9a3b82307e878|9e48bd98ab02d90254e7eda15c5d337016fc5052|1ac8d1e730470dd1454a61ae138677706f82e75d|5e17cd16b5164a0f0263ee6a1a8f16f7aac27fb4|262a32293263964372d1e559d8c7cc9a3da0717f|ab78e8122c407a2dfde2f0140a35f4c0dc493d49) return 0 ;;
  esac
  # #2180 changed services and migrations, but the observer and all
  # executable tools are byte-identical. Accept only the reviewed roots.
  local current=d86cbe86534dd11782c0df97ead0aa0c22556159
  [[ "$sha" == "$current" || "$sha" == "$ui_base" ]] || verify_ui_contract "$sha" ||
    same_app_runtime_tree "$reference" "$sha" || same_app_runtime_tree "$current" "$sha" ||
    same_app_runtime_tree "$ui_base" "$sha" || verify_2207_tree "$sha"
}
same_app_runtime_tree() {
  local reference="$1" sha="$2" ref inventory
  # The observer runs tools/release_ci_event.js. Retain all of tools,
  # .github, root files and module resolution paths in the comparison.
  for ref in "$reference" "$sha"; do
    [[ -z "${observer_trees[$ref]:-}" ]] || continue
    inventory="$(gh api "repos/$app/git/trees/$ref" | jq -ce --arg ref "$ref" '
      select(.sha == $ref and .truncated == false and (.tree | type == "array"))
      | .tree | select(length == (map(.path) | unique | length))
      | select(all(.[]; (.path | type == "string" and length > 0 and (contains("/") | not))
          and (.sha | type == "string" and length == 40 and test("^[0-9a-f]{40}$"))))
      | select(any(.[]; .path == "tools" and .type == "tree" and .mode == "040000")
           and any(.[]; .path == ".github" and .type == "tree" and .mode == "040000"))
      | map([.path,.type,.mode,
          (if .type == "tree" and .mode == "040000" and
              (.path | IN("docs","tests","assets","manager","manager2","manager3","website"))
           then null else .sha end)]) | sort')" || return 1
    observer_trees[$ref]="$inventory"
  done
  [[ "${observer_trees[$sha]}" == "${observer_trees[$reference]}" ]] && return 0
  # Only descend from reviewed APP #2180. Keep tools (including the lock
  # protocol), workflows, migrations and every other root pinned as before.
  [[ "$reference" == d86cbe86534dd11782c0df97ead0aa0c22556159 ]] || return 1
  local changes scope old new part
  changes="$(jq -enr --argjson base "${observer_trees[$reference]}" --argjson head "${observer_trees[$sha]}" '
    def scoped: (.[0]|IN("ai","services")) and .[1]=="tree" and .[2]=="040000";
    def fixed: map(if scoped then .[3]=null else . end);
    select(($base|fixed)==($head|fixed)) |
    [($base[]|select(scoped)) as $a | $head[] | select(.[0]==$a[0] and .[3]!=$a[3])
     | [.[0],$a[3],.[3]]] | select(length>0) | .[] | @tsv')" || return 1
  while IFS=$'\t' read -r scope old new; do
    for part in "$old" "$new"; do
      [[ -z "${manager_parts[$scope:$part]:-}" ]] || continue
      # Compare each non-UI entry by name, type, mode and blob. Only regular
      # files in the exact Manager paths reviewed in #2183/#2187 can vary.
      inventory="$(gh api "repos/$app/git/trees/$part" | jq -ce --arg ref "$part" --arg area "$scope" '
        def manager:
          if $area=="ai" then .path=="ManagerDraftClient.php"
          else .path|IN("ConversationControlService.php","ConversationRecorder.php",
            "GhostEventsQualityReader.php","IncomingUpdateDispatcher.php",
            "Manager3ConversationSnapshot.php","Manager3ReadHttp.php",
            "ManagerAiDraftContextService.php","ManagerAutomaticDraftDispatch.php",
            "ManagerAutomaticDraftService.php","ManagerHandoffDispatchService.php",
            "ManagerPreparedReplyService.php") end;
        def introduced: $area=="services" and
          (.path|IN("ManagerGhostHandoff.php","ManagerGhostQuickReply.php","ManagerGhostWatch.php"));
        def regular: .type=="blob" and .mode=="100644";
        select(.sha==$ref and .truncated==false and (.tree|type=="array")) | .tree
        | select(length>0 and length==(map(.path)|unique|length))
        | select(all(.[]; (.path|type=="string" and length>0 and (contains("/")|not))
            and (.sha|type=="string" and length==40 and test("^[0-9a-f]{40}$"))
            and ((.type=="tree" and .mode=="040000") or
                 (.type=="blob" and (.mode|IN("100644","100755","120000"))))))
        | select($area=="ai" or any(.[]; .path=="ChannelPostRegistryService.php"
              and .type=="blob" and .mode=="100644"))
        | select(all(.[]; ((manager or introduced)|not) or regular))
        | map(select(introduced|not)
              | [.path,.type,.mode,(if manager then null else .sha end)]) | sort')" || return 1
      manager_parts[$scope:$part]="$inventory"
    done
    [[ "${manager_parts[$scope:$old]}" == "${manager_parts[$scope:$new]}" ]] || return 1
  done <<< "$changes"
}
# APP checkout and migrations take the publisher's journal flock.
# Pin that protocol, not the unrelated application revision. If sync
# starts after this check, the server mutex and runtime pins arbitrate.
app_outside_install() {
  local run="$1" sha="$2"
  verify_app_blob tools/deploy_monitor_lock.sh "$sha" 4b324827048b10a9c14f209b9dbaa3bb2cfb1f26 || return 1
  verify_app_blob tools/deploy_locked_migrations.sh "$sha" 437df7029636e658b914797241d77e722d56bc38 || return 1
  verify_app_blob tools/run_deploy_sync.py "$sha" d961506bd357f6b29773b952fab712ec73193eaf || return 1
  # The pinned workflow holds the journal during step 9. Step 10
  # authenticates its migration receipt. Never cache mutable steps.
  gh api "repos/$app/actions/runs/$run/attempts/1/jobs?per_page=100" |
    jq -e --argjson id "$run" --arg sha "$sha" '
      def pre: .name | IN("verify-syntax","verify-inventory","verify / application","verify / diagnostics");
      def outside_sync:
        .name == "deploy" and .status == "in_progress" and (.steps|type) == "array" and
        ([.steps[]|select(.number==9)] as $sync |
         [.steps[]|select(.number==10)] as $proof |
         [.steps[]|select(.status=="in_progress")] as $active |
         ($sync|length)==1 and ($proof|length)==1 and ($active|length)==1 and
         ($active[0].number|type)=="number" and
         $sync[0].name=="Sync canonical production checkout" and
         $proof[0].name=="Apply database migrations and fence the old hotel contour" and
         (($active[0].number>=1 and $active[0].number<9 and
           all($sync[], $proof[]; .status=="pending" and .conclusion==null))
          or ($active[0].number>10 and
              all($sync[], $proof[]; .status=="completed" and .conclusion=="success"))));
      (.jobs|type) == "array" and .total_count == (.jobs|length) and .total_count > 0
      and all(.jobs[]; .run_id == $id and .head_sha == $sha and .run_attempt == 1)
      and (.jobs|length) == ([.jobs[].name]|unique|length)
      and all(.jobs[]; .status | IN("in_progress","queued","waiting","pending","completed"))
      and ((any(.jobs[]; pre) and all(.jobs[]; pre or
             (.name == "deploy" and (.status | IN("queued","waiting","pending")))))
        or (any(.jobs[]; outside_sync) and
            all(.jobs[]; .name=="deploy" or (pre and .status=="completed" and .conclusion=="success")))
        or (any(.jobs[]; .name == "deploy" and .status == "completed" and .conclusion == "success")
             and all(.jobs[]; .status == "completed" or .name == "verify")))' >/dev/null
}
# The only Manager3 step with server access is step 5. Re-read the first
# attempt every time. A race with the switch still meets the journal flock
# and second runtime check on the server. No grant is issued here.
manager3_outside_switch() {
  local run="$1" sha="$2" base=d86cbe86534dd11782c0df97ead0aa0c22556159
  if [[ "$sha" == "$app2207" ]]; then
    verify_2207_tree "$sha" || return 1
  elif [[ "$sha" != "$base" && "$sha" != "$ui_base" ]]; then
    verify_ui_contract "$sha" || same_app_runtime_tree "$base" "$sha" || same_app_runtime_tree "$ui_base" "$sha" ||
      verify_2207_tree "$sha" || return 1
  fi
  gh api "repos/$app/actions/runs/$run/attempts/1/jobs?per_page=100" |
    jq -e --argjson id "$run" --arg sha "$sha" '
      def done: .status == "completed" and .conclusion == "success";
      def waiting: (.status|IN("queued","waiting","pending")) and .conclusion == null;
      def running: .status == "in_progress" and .conclusion == null;
      def outside:
        (.steps|type) == "array" and
        (.steps|length) == ([.steps[].number]|unique|length) and
        all(.steps[]; waiting or done or running) and
        ([.steps[]|select(.number==4 and .name=="Recheck Manager3 admission before server access")] as $check |
         [.steps[]|select(.number==5 and .name=="Revalidate and switch the installed Manager3 interface")] as $switch |
         [.steps[]|select(.status=="in_progress")] as $active |
         ($check|length)==1 and ($switch|length)==1 and ($active|length)==1 and
         ($active[0]|running) and
         ((($active[0].number|IN(1,2,3,4)) and ($switch[0]|waiting) and
            (if $active[0].number==4 then ($check[0]|running) else ($check[0]|waiting) end))
          or (($active[0].number|IN(6,7,13,14,15)) and ($check[0]|done) and ($switch[0]|done))));
      (.jobs|type)=="array" and .total_count==(.jobs|length) and (.total_count|IN(1,2)) and
      .total_count==([.jobs[].id]|unique|length) and
      all(.jobs[]; .run_id==$id and .head_sha==$sha and .run_attempt==1 and .head_branch=="main"
          and (.id|type=="number" and .>0 and .==floor)) and
      ([.jobs[]|select(.name=="prepare")] as $pre |
       [.jobs[]|select(.name=="manager3-interface")] as $ui |
       ($pre|length)==1 and ($pre[0]|waiting or running or done) and
       (if .total_count==1 then ($pre[0]|waiting or running)
        else ($ui|length)==1 and ($pre[0]|done) and
             ($ui[0]|waiting or (running and outside)) end))' >/dev/null
}
# Both read-only PR checks use the reviewed APP QA image. Bind the
# workflow definitions, local actions and tools on BOTH merge inputs.
verify_workspace_tree() {
  local ref="$1" base="$2" tools=01764ea347b5e1f2cec747acfdf4b4fb1e00b8b1
  local github=9a3c9a9998f056a8f1f171074183b1e9e9674e1b
  # Pin the complete QA image on BOTH inputs to the same reviewed base.
  # A PR can predate the merge. It is not a trusted APP runtime successor.
  if [[ "$base" == "$app2207" ]]; then
    verify_2207_tree "$base" || return 1
    tools=634501d649c4dcd2e143fd58118a00d7c56ed48e
  elif verify_ui_contract "$base"; then
    github=c67e6c43d761c309c61b3c3be989bae9d841cad8
    tools="${verified_ui[$base]}"
    if [[ "$tools" == e4a56d0eaa79a5374dfd06a7b62c81596f051d39 ]]; then
      github=833c52b9059c24012c7541d72154d0fd78c3d6d4
    fi
  fi
  [[ -z "${workspace_trees[$tools:$ref]:-}" ]] || return 0
  gh api "repos/$app/git/trees/$ref" | jq -e --arg ref "$ref" --arg tools "$tools" --arg github "$github" '
    .sha==$ref and .truncated==false and (.tree|type=="array")
    and (.tree|length)==([.tree[].path]|unique|length)
    and ([.tree[] | select(.path=="tools" or .path==".github")
        | [.path,.type,.mode,.sha]] | sort) == [
        [".github","tree","040000",$github],
        ["tools","tree","040000",$tools]]' >/dev/null || return 1
  workspace_trees[$tools:$ref]=1
}
app_has_no_writers() {
  local runs="$1" checks workflow path sha blob run qa_base
  # Validate one complete status response before deriving immutable blob checks.
  # Empty output is valid only for an explicitly empty queue.
  checks="$(jq -er --arg app "$app" --arg state "$status" '
    # Pin the read-only CI observer and its JS dependencies to reviewed APP trees.
    def observer:
      .event == "workflow_run" and .workflow_id == 448821500
      and .path == ".github/workflows/release-ci-observer.yml"
      and .head_branch == "main" and (.head_sha == "262a32293263964372d1e559d8c7cc9a3da0717f"
          or .head_sha == "ab78e8122c407a2dfde2f0140a35f4c0dc493d49"
          or ((.head_sha | type == "string" and length == 40 and test("^[0-9a-f]{40}$"))
              and .actor.id == 226193297 and .triggering_actor.id == 226193297
              and .repository.id == 1342493152 and .head_repository.id == 1342493152))
      and .run_attempt == 1 and .pull_requests == []
      and .actor.login == "pyatkoff" and .triggering_actor.login == "pyatkoff";
    def locked_release:
      .workflow_id == 340734782 and .path == ".github/workflows/deploy.yml"
      and .head_branch == "main" and .event == "push" and .run_attempt == 1
      and (.status | IN("in_progress","queued","waiting","pending")) and .pull_requests == []
      and .repository.id == 1342493152 and .head_repository.id == 1342493152
      and .actor.id == 226193297 and .triggering_actor.id == 226193297
      and (.head_sha | type == "string" and length == 40 and test("^[0-9a-f]{40}$"));
    def manager3:
      .workflow_id == 454798596 and .path == ".github/workflows/manager3-ui-route.yml"
      and .head_branch == "main" and .event == "workflow_dispatch" and .run_attempt == 1
      and .status == $state and (.status|IN("in_progress","queued","waiting","pending"))
      and .pull_requests == [] and .repository.id == 1342493152 and .head_repository.id == 1342493152
      and .actor.id == 226193297 and .triggering_actor.id == 226193297
      and .actor.login == "pyatkoff" and .triggering_actor.login == "pyatkoff"
      and (.head_sha|type == "string" and length == 40 and test("^[0-9a-f]{40}$"))
      and (.display_title|test("^m3-ui:v2:(publish|restore|retire):6930365076:[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$"));
    def pr:
      .workflow_id != 340734782 and .workflow_id != 454798596 and
      .event == "pull_request" and (.workflow_id | type == "number") and .workflow_id != 448821500
      and (.head_sha | type == "string" and test("^[0-9a-f]{40}$"))
      and (.pull_requests | type == "array" and length == 1)
      and (.pull_requests[0].head.sha | type == "string" and test("^[0-9a-f]{40}$"))
      and (.pull_requests[0].base.sha | type == "string" and test("^[0-9a-f]{40}$"));
    # Only the reviewed PR checks, never their manual triggers.
    def workspace: .workflow_id | IN(359853352,363300483);
    def pinned_pr:
      (.workflow_id != 384242777 and (workspace|not)) or (
        .event == "pull_request" and .run_attempt == 1
        and .actor.id == 226193297 and .triggering_actor.id == 226193297
        and .repository.id == 1342493152 and .head_repository.id == 1342493152
        and .pull_requests[0].head.repo.id == 1342493152
        and .pull_requests[0].base.repo.id == 1342493152
        and .pull_requests[0].base.ref == "main"
        and .pull_requests[0].head.sha == .head_sha
        and ((workspace|not) or (
          .actor.login=="pyatkoff" and .triggering_actor.login=="pyatkoff"
          and .status==$state and .conclusion==null
          and (.pull_requests[0].number|type=="number" and .>0 and .==floor)
          and (.head_branch|type=="string" and length>0 and .!="main")
          and .pull_requests[0].head.ref==.head_branch
          and .pull_requests[0].base.sha!=.head_sha)));
    if (
    (.workflow_runs | type) == "array" and .total_count == (.workflow_runs | length)
    and .total_count == ([.workflow_runs[].id] | unique | length)
    and all(.workflow_runs[];
      (.id | type == "number" and . > 0 and . == floor)
      and .repository.full_name == $app and .head_repository.full_name == $app
      and (pr or observer or locked_release or manager3) and pinned_pr)
    ) then
      if .total_count == 0 then ""
      else [.workflow_runs[] as $run
        | ($run | if observer or locked_release or manager3 then .head_sha else .head_sha, .pull_requests[0].base.sha end) as $ref
        | [$run.workflow_id, $run.path, $ref, $run.id, ($run | if workspace then .pull_requests[0].base.sha else "-" end)]]
        | unique[] | @tsv
      end
    else error("invalid APP queue") end' <<< "$runs")" || return 1
  [[ -n "$checks" ]] || return 0
  [[ -n "$standing" ]] || return 1
  # Reject unknown workflows across the whole response before fetching files.
  local -A pins=()
  while IFS=$'\t' read -r workflow path sha run qa_base; do
    case "$workflow:$path" in
      454798596:.github/workflows/manager3-ui-route.yml) blob=58a5b774329e3f3fe692f79649dcb6b1b9a5a10a ;;
      340734782:.github/workflows/deploy.yml) blob=4c57d77bb2b4e1d9ea25dc89e428c2682089bb89 ;;
      448821500:.github/workflows/release-ci-observer.yml) blob=ecedfa3cbea56005ba4505cc1cd28eacc1ee7e39 ;;
      340550044:.github/workflows/regression-tests.yml) blob=b7fe8ae9974e349ab413765b1f54f233c5cf98b9 ;;
      384242777:.github/workflows/channel-post-context.yml) blob=cdb4136effb11d72b88dc0b741099335579bd5e3 ;;
      359853352:.github/workflows/workspace-photo-viewer.yml) blob=e192cfd7621d985eec3f3aa409d4b016262198e3 ;;
      363300483:.github/workflows/workspace-sound.yml) blob=f721461249e6b14968174b90cf7cb37c61f5a84b ;;
      343986842:.github/workflows/workspace-v2-visual-qa.yml) blob=750a0f43bfbb6b82c4da4655b9664f20b8ead996 ;;
      384671093:.github/workflows/manager-personal-workspace.yml) blob=3b5a481e7b642428cc223fe2f86a6605906102e9 ;;
      348353174:.github/workflows/retired-domain-guard.yml) blob=fa0391596dde3f8a39e734d2e71d1fdb4597633a ;;
      *) return 1 ;;
    esac
    pins[$workflow]="$blob"
  done <<< "$checks"
  # A linked PR may have advanced. Verify the run SHA and linked PR base.
  while IFS=$'\t' read -r workflow path sha run qa_base; do
    verify_app_blob "$path" "$sha" "${pins[$workflow]}" || return 1
    if [[ "$workflow" = 454798596 ]]; then
      manager3_outside_switch "$run" "$sha" || return 1
    fi
    if [[ "$workflow" = 340734782 ]]; then
      app_outside_install "$run" "$sha" || return 1
    fi
    if [[ "$workflow" = 448821500 ]]; then
      verify_app_observer_tree "$sha" || return 1
    fi
    if [[ "$workflow" = 359853352 || "$workflow" = 363300483 ]]; then
      verify_workspace_tree "$sha" "$qa_base" || return 1
    fi
    if [[ "$workflow" = 340550044 || "$workflow" = 343986842 || "$workflow" = 384242777 || "$workflow" = 363300483 ]]; then
      verify_app_blob .github/workflows/ci-change-scope.yml "$sha" bc80641a2ebf7caac4fe7a23eb28e73971cde196 || return 1
    fi
  done <<< "$checks"
  jq -r '.workflow_runs[] | "PRICE_ISOLATED_APP_TESTS_OK run_id=\(.id)"' <<< "$runs"
}
# Include retries after the first busy response, exclude initial checks.
wait_start=''
report_app_wait() {
  local elapsed=0
  if [[ -n "$wait_start" ]]; then elapsed=$(( SECONDS - wait_start )); fi
  echo "PRICE_APP_WAIT_END outcome=$1 retries=$((check - 1)) elapsed_s=$elapsed"
}
check_queue_deadline() {
  now="$(date -u +%s)"
  if (( now >= expiry )); then
    report_app_wait expired
    exit 1
  fi
}
declare -A verified_blobs=() observer_trees=() manager_parts=() workspace_trees=() reviewed_2207=() verified_ui=()
check=0
retried_page=''
while :; do
  (( check += 1 ))
  blocking_status=''
  for status in in_progress queued waiting pending requested; do
    check_queue_deadline
    # The dedicated queue excludes another publisher. Reject old revisions and unknown jobs.
    scheduled=$(gh api "repos/$repo/actions/workflows/346454799/runs?event=schedule&status=$status&per_page=2")
    others=$(jq -er --arg status "$status" --argjson self "$GITHUB_RUN_ID" --arg sha "$GITHUB_SHA" '
      select((.workflow_runs|type) == "array" and .total_count == (.workflow_runs|length))
      | [.workflow_runs[] | select(.id != $self)]
      | select(all(.[]; .workflow_id == 346454799 and .event == "schedule" and
          .head_branch == "main" and .head_sha == $sha and .run_attempt == 1 and
          .status == $status and (.id|tostring|test("^[1-9][0-9]+$"))))
      | map(.id) | join(" ")' <<< "$scheduled") || {
      echo "PRICE_SCHEDULED_RUN_CHECK_STOP status=$status"
      exit 1
    }
    for other in $others; do
      gh api "repos/$repo/actions/runs/$other/attempts/1/jobs?per_page=100" |
        jq -e --argjson id "$other" --arg sha "$GITHUB_SHA" '
          (.jobs|type) == "array" and .total_count == (.jobs|length)
          and all(.jobs[]; .run_id == $id and .head_sha == $sha and .run_attempt == 1)
          and (.jobs|length) == ([.jobs[].name]|unique|length)
          and any(.jobs[]; .name == "validate" or .name == "collect-production")
          and all(.jobs[]; (.name | IN("validate","validate-tours","collect-production","tour-maintenance","price-calculation","price-minima","telegram-verification"))
              and ((.name != "price-minima" and .name != "telegram-verification") or (.status == "completed" and .conclusion == "skipped"))
              and (.status | IN("queued","waiting","pending","requested","in_progress","completed"))
              and (.name != "collect-production" or
                  (.status != "in_progress" and (.status != "completed" or (.conclusion | IN("success","skipped"))))))' >/dev/null || exit 1
    done
    app_runs="$(gh api "repos/$app/actions/runs?status=$status&per_page=100")"
    if ! app_has_no_writers "$app_runs"; then
      # GitHub sometimes returns a total from a different instant. Never
      # accept partial data. Re-read all statuses once, under the same cutoff.
      if counts="$(jq -er '
        select((.workflow_runs|type)=="array" and (.workflow_runs|length)<=100
          and (.total_count|type=="number" and .==floor and .>=0 and .<=100)
          and .total_count!=(.workflow_runs|length))
        | "total=\(.total_count) rows=\(.workflow_runs|length)"' <<< "$app_runs")"; then
        echo "PRICE_APP_INCOMPLETE status=$status $counts"
        if [[ -n "$standing" && -z "$retried_page" ]]; then
          retried_page="$status"
          if [[ -z "$wait_start" ]]; then wait_start=$SECONDS; fi
          continue 2
        fi
      fi
      blocking_status="$status"
      break
    fi
  done
  check_queue_deadline
  if [[ -z "$blocking_status" ]]; then
    report_app_wait clear
    break
  fi
  if [[ -z "$wait_start" ]]; then wait_start=$SECONDS; fi
  if (( now + 60 >= expiry )) || [[ -z "$standing" && "$check" -ge 6 ]]; then
    report_app_wait blocked
    echo "PRICE_APP_ACTIONS_BUSY_STOP status=$blocking_status"
    exit 1
  fi
  echo "PRICE_APP_ACTIONS_WAIT status=$blocking_status"
  if [[ -n "$standing" ]]; then sleep 10; else sleep 4; fi
done
test "$(gh api "repos/$repo/git/ref/heads/main" --jq .object.sha)" = "$GITHUB_SHA"
verify_feed_permit
if [[ -n "$standing" ]]; then
  verify_standing "$(gh api "repos/$app/issues/comments/7336465222")" >/dev/null
else
  test "$(gh api "repos/$app/issues/1566" --jq .updated_at)" = "$content_updated"
  # GitHub timestamps have second precision. Recheck the one-shot grant itself.
  current_handoff="$(gh api "repos/$app/issues/comments/7336465222")"
  printf '%s\n' "$handoff" "$current_handoff" | jq -es '
    def grant: [.updated_at, .user.id, .user.login, .body];
    length == 2 and (.[0] | grant) == (.[1] | grant)' >/dev/null
fi
now="$(date -u +%s)"
(( expiry > now && expiry <= now + max_window ))
relay="$RUNNER_TEMP/price_publisher_relay.py"
[[ -f "$relay" && ! -L "$relay" ]]
test "$(sha256sum "$relay" | cut -d' ' -f1)" = f14666ad09ef50d3fbcb1ee8827f5c651d08a397f8488739070592075a180a20
PRICE_STANDING_SHA256="$standing" python3 -I "$relay" "$expiry" "$authority_revision" "$bundle_sha" </dev/null
