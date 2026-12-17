"use client";

import { motion } from "framer-motion";
import Link from "next/link";
import { History, Trash2, FileText, Scissors } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { useSplitterStore } from "@/store/splitter-store";
import { formatBytes } from "@/lib/utils";
import { toast } from "sonner";

export default function HistoryPage() {
  const { history, clearHistory } = useSplitterStore();

  return (
    <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
        <div className="mb-8 flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-bold tracking-tight">History</h1>
            <p className="mt-2 text-muted-foreground">
              Recent PDF splits stored locally in your browser. Mark scheme
              extractions are not saved here.
            </p>
          </div>
          {history.length > 0 && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                clearHistory();
                toast.message("History cleared");
              }}
            >
              <Trash2 className="h-4 w-4" />
              Clear
            </Button>
          )}
        </div>

        {history.length === 0 ? (
          <Card className="border-dashed">
            <CardContent className="flex flex-col items-center justify-center py-16 text-center">
              <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-muted/60">
                <History className="h-7 w-7 text-muted-foreground" />
              </div>
              <p className="font-medium">No splits yet</p>
              <p className="mt-1 max-w-sm text-sm text-muted-foreground">
                Completed splits will appear here so you can review the parts
                and sizes you created.
              </p>
              <Button asChild variant="outline" size="sm" className="mt-5 gap-1.5">
                <Link href="/split">
                  <Scissors className="h-3.5 w-3.5" />
                  Open splitter
                </Link>
              </Button>
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-4">
            {history.map((item, i) => (
              <motion.div
                key={item.id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: i * 0.04 }}
              >
                <Card>
                  <CardHeader className="pb-3">
                    <div className="flex items-start gap-3">
                      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/12 text-primary">
                        <FileText className="h-5 w-5" />
                      </div>
                      <div className="flex-1">
                        <CardTitle className="text-base">{item.originalName}</CardTitle>
                        <CardDescription>
                          {new Date(item.createdAt).toLocaleString()} ·{" "}
                          {item.parts.length} part{item.parts.length > 1 ? "s" : ""}
                        </CardDescription>
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-2 pt-0">
                    {item.parts.map((p) => (
                      <div
                        key={p.name}
                        className="flex justify-between rounded-xl bg-muted/30 px-3 py-2 text-sm"
                      >
                        <span>
                          {p.name}{" "}
                          <span className="text-muted-foreground">({p.pages})</span>
                        </span>
                        <span className="text-muted-foreground">
                          {formatBytes(p.size)}
                        </span>
                      </div>
                    ))}
                    {item.skipped && (
                      <p className="text-xs text-muted-foreground">
                        Skipped: {item.skipped}
                      </p>
                    )}
                  </CardContent>
                </Card>
              </motion.div>
            ))}
          </div>
        )}
      </motion.div>
    </div>
  );
}
