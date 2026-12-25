# Pipe analysis/tatsumi-reconstruct.js --csv into this script.
d <- read.csv(file("stdin"))
png("docs/trainer-pilot.png",width=1540,height=960,res=155,bg="white")
par(mfrow=c(2,1),mar=c(3.2,4,3,1),oma=c(0,0,0.4,0.6),las=1,mgp=c(1.75,.45,0),
    family=if(Sys.info()[["sysname"]]=="Darwin") "Hiragino Sans" else "sans",
    cex.axis=.84,col.axis="#41596d",fg="#17364b")
blue <- "#134874"
red <- "#bc461c"
green <- "#027969"
panel <- function(label,end,ticks,lim,step=1) {
  x <- seq(0,end,step)
  plot(0,0,type="n",xlim=c(0,end),ylim=lim,xaxs="i",yaxs="i",axes=FALSE,
       xlab="離台後の時間（秒）",ylab="")
  abline(h=ticks,v=x,col="#dce5ea")
  abline(h=0,col="#91a6b5")
  axis(1,x,tick=FALSE)
  axis(2,ticks,tick=FALSE)
  title(main=label,adj=0,cex.main=1.03,line=1)
}
key <- function(labels,col,ltys) {
  legend("topright",inset=c(0,-.27),legend=labels,col=col,lty=ltys,lwd=2.6,horiz=TRUE,
         bty="n",cex=.8,xpd=NA)
}
panel("全機重心の移動量（mm）　＋後方",4,seq(-60,80,20),c(-75,85),.5)
rect(0,-44.89,4,47.93,col="#17796412",border=NA)
abline(h=c(-44.89,47.93),lty=3,col=green)
lines(d$t,d$requiredMM,lwd=2.5,col=red)
points(d$t,d$requiredMM,pch=16,col=red,cex=.65)
d2 <- subset(d,!is.na(cgMM))
lines(d2$t,d2$cgMM,lwd=2.5,col=blue)
text(3.94,57,"設計機の後方限界  47.9",adj=1,col=green,cex=.78)
key(c("竜海の局所推定","設計機でピッチに適合"),c(red,blue),c(1,1))
panel("機首角（°）",15,seq(-12,8,4),c(-14,9))
lines(d$t,d$customPull_pitch,lwd=2.2,col=red,lty=2)
lines(d$t,d$customRefitManual_pitch,lwd=2.4,col=green)
points(d$t,d$log_pitch,pch=16,col=blue,cex=.61)
lines(d$t,d$log_pitch,lwd=1.3,col=blue)
key(c("竜海の実測","引き起こしのみ","推定操作を再生"),c(blue,red,green),c(1,2,1))
dev.off()
