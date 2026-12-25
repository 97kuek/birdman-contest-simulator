d <- read.csv(file("stdin"))
for (v in unique(d$speed)) for (k in unique(d$gain)) {
  m <- subset(d,speed==v & gain==k)
  e <- eigen(xtabs(value ~ row+col,m),only.values=TRUE)$values
  z <- e[Im(e)>0]
  z <- z[order(Im(z))]
  cat(sprintf("%4.1f m/s  %.1fx  Mq=%7.2f  maxRe=%+.4f  ",v,k,m$torqueSlope[1],max(Re(e))))
  cat(paste(sprintf("T=%.3fs Re=%+.4f zeta=%.3f",2*pi/Im(z),Re(z),-Re(z)/Mod(z)),collapse="  |  "))
  cat("  real roots:",sprintf("%.3f",Re(e[Im(e)==0])),"\n")
}
