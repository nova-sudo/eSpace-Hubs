"use client";

import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Button, Card, Loader, PageContainer } from "@/components/ui";
import { useHubLink } from "@/features/hubs";
import { PacketHeader } from "./packet-header";
import { PacketHistory } from "./packet-history";
import { PacketView } from "./packet-view";
import { useReviewPacket } from "./use-review-packet";

/** Where the reader came from: their own evidence, or the report's page. */
function backTo(access, packet, link) {
  if (access === "owner") return { href: link("/evidence"), label: "Evidence" };
  if (access === "manager" && packet?.submitter?.id) {
    // A report's page is in the manager hub only, whichever hub the link was opened in.
    return { href: `/manager/employees/${packet.submitter.id}`, label: packet.submitter.displayName || "Their goals" };
  }
  return { href: link("/"), label: "Home" };
}

export function PacketPage({ id, onExportPdf }) {
  const { loading, packet, access, versions, previous, error, refresh } = useReviewPacket(id);
  const link = useHubLink();
  const back = backTo(access, packet, link);
  return (
    <PageContainer className="pb-36" innerClassName="flex flex-col gap-4">
      {loading ? (
        <div className="flex justify-center py-10 text-muted-fg"><Loader label="Loading packet" /></div>
      ) : (
        <>
          <Button as={Link} href={back.href} variant="soft" className="self-start bg-card pl-4">
            <ArrowLeft size={16} aria-hidden="true" />
            {back.label}
          </Button>
          {error || !packet ? (
            <Card className="p-5">
              {error?.code === "not_found" || (!error && !packet) ? (
                <p className="text-[14px] text-fg">This packet isn&apos;t yours to see, or it no longer exists.</p>
              ) : (
                <div className="flex items-center justify-between gap-3">
                  <p className="text-[14px] text-fg">Couldn&apos;t load this packet. Try again.</p>
                  <Button onClick={() => refresh()}>Retry</Button>
                </div>
              )}
            </Card>
          ) : (
            <>
              <PacketHeader packet={packet} onExportPdf={onExportPdf} />
              <PacketHistory packet={packet} versions={versions} previous={previous} hrefFor={(v) => link(`/packets/${v}`)} />
              <PacketView packet={packet} mode="page" />
            </>
          )}
        </>
      )}
    </PageContainer>
  );
}
